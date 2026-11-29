'use strict';
/** Règles du jeu : régénération des boosters et tirage des cartes (exécuté uniquement côté serveur). */
const crypto = require('crypto');
const { RARITIES, effectiveOdds } = require('./rarities');

const RULES = {
  CARDS_PER_PACK: 5,
  WELCOME_BOOSTERS: 3,
  MAX_BOOSTERS: 5,
  REGEN_MS: 3 * 60 * 60 * 1000, // 1 booster toutes les 3 heures
};

/**
 * Applique la régénération en temps réel.
 * stock = { available, regen_anchor } ; regen_anchor = début du cycle de 3 h en cours (null si plein).
 * Fonction pure : renvoie un nouvel état.
 */
function applyRegen(stock, now = new Date()) {
  let available = stock.available;
  let anchor = stock.regen_anchor ? new Date(stock.regen_anchor) : null;
  if (available >= RULES.MAX_BOOSTERS) return { available, regen_anchor: null };
  if (!anchor || anchor > now) anchor = new Date(now);
  const gained = Math.floor((now - anchor) / RULES.REGEN_MS);
  if (gained > 0) {
    available = Math.min(RULES.MAX_BOOSTERS, available + gained);
    anchor = available >= RULES.MAX_BOOSTERS ? null : new Date(anchor.getTime() + gained * RULES.REGEN_MS);
  }
  return { available, regen_anchor: anchor };
}

/** Consomme un booster (après régénération). Lève une erreur s'il n'y en a pas. */
function consumeBooster(stock, now = new Date()) {
  const s = applyRegen(stock, now);
  if (s.available < 1) {
    const err = new Error('Aucun booster disponible pour le moment.');
    err.status = 409;
    throw err;
  }
  // Si le stock était plein, la régénération redémarre maintenant.
  const anchor = s.available >= RULES.MAX_BOOSTERS ? new Date(now) : s.regen_anchor;
  return { available: s.available - 1, regen_anchor: anchor };
}

function msUntilNext(stock, now = new Date()) {
  const s = applyRegen(stock, now);
  if (!s.regen_anchor) return null;
  return Math.max(0, s.regen_anchor.getTime() + RULES.REGEN_MS - now.getTime());
}

function publicStock(stock, now = new Date()) {
  const s = applyRegen(stock, now);
  return {
    available: s.available,
    max: RULES.MAX_BOOSTERS,
    nextInMs: msUntilNext(stock, now),
    regenMs: RULES.REGEN_MS,
  };
}

function groupByRarity(cards) {
  const g = {};
  for (const r of RARITIES) g[r.id] = [];
  for (const c of cards) (g[c.rarity] || (g[c.rarity] = [])).push(c);
  return g;
}

/** Tire une rareté selon les poids, puis une carte au hasard dans cette rareté. */
function drawCards(cards, count = RULES.CARDS_PER_PACK, rand = crypto.randomInt) {
  const groups = groupByRarity(cards);
  const odds = effectiveOdds(groups);
  const order = RARITIES.filter(r => odds[r.id] > 0);
  if (!order.length) throw new Error('Aucune carte disponible.');
  const SCALE = 1_000_000_000;
  const out = [];
  for (let i = 0; i < count; i++) {
    const roll = rand(0, SCALE) / SCALE;
    let acc = 0;
    let rarity = order[order.length - 1].id;
    for (const r of order) {
      acc += odds[r.id];
      if (roll < acc) { rarity = r.id; break; }
    }
    const list = groups[rarity];
    out.push(list[rand(0, list.length)]);
  }
  return out;
}

module.exports = { RULES, applyRegen, consumeBooster, msUntilNext, publicStock, drawCards, groupByRarity };
