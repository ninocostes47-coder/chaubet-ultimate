'use strict';
const auth = require('./auth');
const { RULES, consumeBooster, publicStock, drawCards } = require('./game');
const { RARITIES, BY_ID, effectiveOdds } = require('./rarities');
const { groupByRarity } = require('./game');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const CARD_COLS = 'id, name, rating, position, nation, rarity, stats, image, thumb, sort_order, active, image_version, gen';

/** Adresse des images : fichier du dossier public/cards, ou image stockée en base (cartes ajoutées via l'Admin). */
function withUrls(c) {
  const v = c.image_version || 0;
  const imageUrl = c.image === 'db' ? `/img/cards/${encodeURIComponent(c.id)}/full?v=${v}` : `/cards/${c.image}?r=${v}`;
  const thumbUrl = c.thumb === 'db' ? `/img/cards/${encodeURIComponent(c.id)}/thumb?v=${v}` : `/cards/${c.thumb || c.image}?r=${v}`;
  return { id: c.id, name: c.name, rating: c.rating, position: c.position, nation: c.nation, rarity: c.rarity,
    stats: c.stats, imageUrl, thumbUrl, active: c.active, sortOrder: c.sort_order,
    gen: c.gen || null, sourceUrl: c.gen ? `/img/cards/${encodeURIComponent(c.id)}/source?v=${v}` : null };
}

let cardCache = null;
function invalidateCards() { cardCache = null; }
async function allCards(db) {
  if (cardCache && cardCache.at > Date.now() - 60_000) return cardCache.all;
  const { rows } = await db.query(`SELECT ${CARD_COLS} FROM cards ORDER BY sort_order, created_at`);
  const all = rows.map(withUrls);
  cardCache = { at: Date.now(), all, active: all.filter(c => c.active) };
  return all;
}
async function activeCards(db) { await allCards(db); return cardCache.active; }

function publicConfig(cards) {
  const odds = effectiveOdds(groupByRarity(cards));
  return {
    rules: RULES,
    rarities: RARITIES.map(r => ({ id: r.id, label: r.label, min: r.min, max: r.max, rank: r.rank, odds: odds[r.id] })),
  };
}

// ---------- Comptes ----------
async function register(db, body) {
  const username = typeof body.username === 'string' ? body.username.trim() : body.username;
  const err = auth.validateUsername(username) || auth.validatePassword(body.password);
  if (err) throw new HttpError(400, err);
  const hash = await auth.hashPassword(body.password);
  try {
    return await db.tx(async c => {
      const { rows } = await c.query(
        `INSERT INTO users (username, username_key, password_hash, welcome_granted, last_login_at)
         VALUES ($1,$2,$3,TRUE,now()) RETURNING id, username, created_at`,
        [username, auth.usernameKey(username), hash]);
      const user = rows[0];
      // Cadeau de bienvenue : 3 boosters, attribués une seule fois, dans la même transaction que la création du compte.
      await c.query('INSERT INTO booster_stock (user_id, available, regen_anchor) VALUES ($1,$2,now())',
        [user.id, RULES.WELCOME_BOOSTERS]);
      const session = await auth.createSession(c, user.id);
      return { user, session };
    });
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Ce pseudonyme est déjà pris.');
    throw e;
  }
}

async function login(db, body) {
  if (typeof body.username !== 'string' || typeof body.password !== 'string') throw new HttpError(400, 'Pseudonyme et mot de passe requis.');
  const { rows } = await db.query('SELECT id, username, created_at, password_hash FROM users WHERE username_key = $1',
    [auth.usernameKey(body.username)]);
  const u = rows[0];
  const ok = await auth.verifyPassword(body.password, u ? u.password_hash : await auth.getDummyHash());
  if (!u || !ok) throw new HttpError(401, 'Pseudonyme ou mot de passe incorrect.');
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [u.id]);
  const session = await auth.createSession(db, u.id);
  return { user: { id: u.id, username: u.username, created_at: u.created_at }, session };
}

// ---------- Joueur ----------
async function getStock(db, userId) {
  const { rows } = await db.query('SELECT available, regen_anchor, total_opened FROM booster_stock WHERE user_id = $1', [userId]);
  return rows[0] || { available: 0, regen_anchor: null, total_opened: 0 };
}

async function me(db, user) {
  if (!user) return { user: null };
  const stock = await getStock(db, user.id);
  return { user: { username: user.username, createdAt: user.created_at }, boosters: publicStock(stock), serverTime: Date.now() };
}

async function collection(db, user) {
  const { rows } = await db.query(
    'SELECT card_id, quantity, first_obtained_at FROM user_cards WHERE user_id = $1', [user.id]);
  return { owned: rows.map(r => ({ cardId: r.card_id, quantity: r.quantity, firstObtainedAt: r.first_obtained_at })) };
}

async function profile(db, user) {
  const [stock, coll, cards, recent] = await Promise.all([
    getStock(db, user.id),
    db.query(`SELECT uc.card_id, uc.quantity, c.rarity, c.rating FROM user_cards uc JOIN cards c ON c.id = uc.card_id
              WHERE uc.user_id = $1`, [user.id]),
    activeCards(db),
    db.query(`SELECT o.id, o.opened_at, json_agg(json_build_object('cardId', oc.card_id, 'isNew', oc.is_new) ORDER BY oc.slot) AS cards
              FROM booster_openings o JOIN opening_cards oc ON oc.opening_id = o.id
              WHERE o.user_id = $1 GROUP BY o.id ORDER BY o.opened_at DESC LIMIT 6`, [user.id]),
  ]);
  const activeIds = new Set(cards.map(c => c.id));
  const owned = coll.rows;
  const distinct = owned.filter(r => activeIds.has(r.card_id)).length;
  const rarest = owned.slice().sort((a, b) =>
    (BY_ID[b.rarity].rank - BY_ID[a.rarity].rank) || (b.rating - a.rating))[0] || null;
  const byRarity = {};
  for (const r of RARITIES) byRarity[r.id] = { owned: 0, total: 0 };
  for (const c of cards) byRarity[c.rarity].total++;
  for (const o of owned) if (activeIds.has(o.card_id)) byRarity[o.rarity].owned++;
  const av = await require('./avatars').avatarMap(db, [user.id]);
  return {
    username: user.username,
    avatarUrl: av[String(user.id)] || null,
    isAdmin: require('./admin').isAdmin(user),
    memberSince: user.created_at,
    boosters: publicStock(stock),
    boostersOpened: stock.total_opened,
    totalCards: owned.reduce((s, r) => s + r.quantity, 0),
    distinctCards: distinct,
    catalogSize: cards.length,
    completion: cards.length ? Math.round((distinct / cards.length) * 1000) / 10 : 0,
    rarestCardId: rarest ? rarest.card_id : null,
    byRarity,
    recentOpenings: recent.rows.map(r => ({ id: r.id, openedAt: r.opened_at, cards: r.cards })),
  };
}

// ---------- Ouverture d'un booster (transactionnelle) ----------
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;

async function openBooster(db, user, body) {
  const key = body && body.requestKey;
  if (typeof key !== 'string' || !KEY_RE.test(key)) throw new HttpError(400, 'Requête invalide.');
  const cards = await activeCards(db);

  const result = await db.tx(async c => {
    // Verrouille la ligne du joueur : deux ouvertures simultanées sont traitées l'une après l'autre.
    const st = (await c.query('SELECT available, regen_anchor, total_opened FROM booster_stock WHERE user_id = $1 FOR UPDATE', [user.id])).rows[0];
    if (!st) throw new HttpError(409, 'Aucun booster disponible.');

    // Double clic / réseau instable : la même requête renvoie la même ouverture, sans consommer un 2e booster.
    const existing = (await c.query('SELECT id, opened_at FROM booster_openings WHERE user_id = $1 AND request_key = $2', [user.id, key])).rows[0];
    if (existing) {
      const prev = await c.query(
        `SELECT oc.slot, oc.card_id, oc.is_new, uc.quantity FROM opening_cards oc
         LEFT JOIN user_cards uc ON uc.user_id = $2 AND uc.card_id = oc.card_id
         WHERE oc.opening_id = $1 ORDER BY oc.slot`, [existing.id, user.id]);
      return { openingId: existing.id, replay: true, stock: st,
        cards: prev.rows.map(r => ({ cardId: r.card_id, isNew: r.is_new, quantity: r.quantity })) };
    }

    const now = new Date();
    let next;
    try { next = consumeBooster(st, now); } catch (e) { throw new HttpError(409, e.message); }

    const drawn = drawCards(cards, RULES.CARDS_PER_PACK);
    const ids = [...new Set(drawn.map(d => d.id))];
    const ownedRows = (await c.query('SELECT card_id FROM user_cards WHERE user_id = $1 AND card_id = ANY($2::text[])',
      [user.id, '{' + ids.map(i => '"' + i + '"').join(',') + '}'])).rows;
    const seen = new Set(ownedRows.map(r => r.card_id));

    const openingId = (await c.query('INSERT INTO booster_openings (user_id, request_key, opened_at) VALUES ($1,$2,$3) RETURNING id',
      [user.id, key, now])).rows[0].id;

    const out = [];
    for (let slot = 0; slot < drawn.length; slot++) {
      const card = drawn[slot];
      const isNew = !seen.has(card.id);
      seen.add(card.id);
      await c.query('INSERT INTO opening_cards (opening_id, slot, card_id, rarity, is_new) VALUES ($1,$2,$3,$4,$5)',
        [openingId, slot, card.id, card.rarity, isNew]);
      const q = (await c.query(
        `INSERT INTO user_cards (user_id, card_id, quantity, first_obtained_at, last_obtained_at) VALUES ($1,$2,1,$3,$3)
         ON CONFLICT (user_id, card_id) DO UPDATE SET quantity = user_cards.quantity + 1, last_obtained_at = $3
         RETURNING quantity`, [user.id, card.id, now])).rows[0].quantity;
      out.push({ cardId: card.id, isNew, quantity: q });
    }

    await c.query('UPDATE booster_stock SET available = $2, regen_anchor = $3, total_opened = total_opened + 1 WHERE user_id = $1',
      [user.id, next.available, next.regen_anchor]);
    return { openingId, replay: false, stock: { ...next, total_opened: st.total_opened + 1 }, cards: out };
  });

  return { openingId: result.openingId, replay: result.replay, cards: result.cards, boosters: publicStock(result.stock) };
}

module.exports = { HttpError, activeCards, allCards, invalidateCards, withUrls, publicConfig, register, login, me, collection, profile, openBooster };
