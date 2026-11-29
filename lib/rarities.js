'use strict';
/**
 * Raretés de CHAUBET ULTIMATE.
 *
 * - min/max : plage de note générale qui définit la rareté par défaut d'une carte.
 * - weight  : poids de tirage de la RARETÉ (indépendant du nombre de cartes dedans).
 *             Les raretés sans aucune carte sont ignorées et leur poids est
 *             automatiquement redistribué (proportionnellement) aux autres.
 *
 * Ces valeurs sont celles par défaut : elles se règlent ensuite depuis la page Admin du site.
 * Table d'origine du cahier des charges (pour revenir en arrière si besoin) :
 *   bronze 40 · argent 25 · bleu 15 · violet 9 · rouge 6 · or 3 · or_brillant 1.5 · ultra_brillant 0.5
 * Elle a été rééquilibrée car avec les 23 cartes actuelles (1 seule Bronze, 0 Argent),
 * la carte Bronze serait sortie sur environ la moitié des tirages.
 */
const RARITIES = [
  { id: 'bronze',         label: 'Bronze',         min: 40, max: 64, weight: 15,  rank: 1 },
  { id: 'argent',         label: 'Argent',         min: 65, max: 74, weight: 13,  rank: 2 },
  { id: 'bleu',           label: 'Bleu',           min: 75, max: 79, weight: 12,  rank: 3 },
  { id: 'violet',         label: 'Violet',         min: 80, max: 84, weight: 18,  rank: 4 },
  { id: 'rouge',          label: 'Rouge',          min: 85, max: 89, weight: 36,  rank: 5 },
  { id: 'or',             label: 'Or',             min: 90, max: 93, weight: 14.5, rank: 6 },
  { id: 'or_brillant',    label: 'Or brillant',    min: 94, max: 97, weight: 4.5, rank: 7 },
  { id: 'ultra_brillant', label: 'Ultra brillant', min: 98, max: 99, weight: 1,   rank: 8 },
];

const BY_ID = Object.fromEntries(RARITIES.map(r => [r.id, r]));
const DEFAULT_WEIGHTS = Object.fromEntries(RARITIES.map(r => [r.id, r.weight]));

/** Remplace les poids (réglés depuis la page Admin). Les valeurs invalides sont ignorées. */
function setWeights(weights) {
  for (const r of RARITIES) {
    const w = Number(weights && weights[r.id]);
    r.weight = Number.isFinite(w) && w >= 0 && w <= 1000 ? w : DEFAULT_WEIGHTS[r.id];
  }
}
function getWeights() { return Object.fromEntries(RARITIES.map(r => [r.id, r.weight])); }

function rarityForRating(rating) {
  const r = RARITIES.find(x => rating >= x.min && rating <= x.max);
  if (r) return r.id;
  return rating < 40 ? 'bronze' : 'ultra_brillant';
}

/** Probabilités effectives (0..1) par rareté, selon les raretés qui contiennent des cartes. */
function effectiveOdds(cardsByRarity) {
  const avail = RARITIES.filter(r => (cardsByRarity[r.id] || []).length > 0 && r.weight > 0);
  const total = avail.reduce((s, r) => s + r.weight, 0);
  const out = {};
  for (const r of RARITIES) out[r.id] = 0;
  for (const r of avail) out[r.id] = r.weight / total;
  return out;
}

module.exports = { RARITIES, BY_ID, DEFAULT_WEIGHTS, rarityForRating, effectiveOdds, setWeights, getWeights };
