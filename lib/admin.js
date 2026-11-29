'use strict';
/** Page Admin : gestion des cartes et des probabilités. Réservée aux pseudos listés dans ADMIN_USERS. */
const { HttpError, allCards, invalidateCards, publicConfig, activeCards } = require('./api');
const { RARITIES, BY_ID, DEFAULT_WEIGHTS, rarityForRating, setWeights, getWeights } = require('./rarities');

const STAT_KEYS = ['VIT', 'OAT', 'CUIS', 'CONT', 'PC', 'PLG'];
const MAX_IMAGE = 3 * 1024 * 1024;

function adminSet() {
  return new Set(String(process.env.ADMIN_USERS || '').split(',').map(s => s.trim().normalize('NFKC').toLowerCase()).filter(Boolean));
}
/** Propriétaire : pseudo listé dans ADMIN_USERS (Nidi). Lui seul peut nommer ou retirer des admins. */
function isOwner(user) { return !!user && adminSet().has(String(user.username).normalize('NFKC').toLowerCase()); }
/** Admin : propriétaire, ou joueur nommé admin par le propriétaire. */
function isAdmin(user) { return !!user && (isOwner(user) || user.is_admin === true); }

async function listAdmins(db) {
  const owners = adminSet();
  const { rows } = await db.query('SELECT id, username, username_key, is_admin, created_at FROM users WHERE is_admin OR username_key = ANY($1::text[]) ORDER BY username_key',
    ['{' + [...owners].map(o => '"' + o.replace(/"/g, '') + '"').join(',') + '}']);
  return { admins: rows.map(r => ({ username: r.username, owner: owners.has(r.username_key) })) };
}

async function setAdmin(db, body) {
  const username = body && typeof body.username === 'string' ? body.username.trim() : '';
  if (!username) throw new HttpError(400, 'Indique un pseudonyme.');
  const key = username.normalize('NFKC').toLowerCase();
  const { rows } = await db.query('SELECT id, username FROM users WHERE username_key = $1', [key]);
  if (!rows[0]) throw new HttpError(404, `Aucun joueur ne s'appelle « ${username.slice(0, 30)} ».`);
  if (adminSet().has(key)) throw new HttpError(400, `${rows[0].username} est le propriétaire du jeu : ses droits ne peuvent pas être modifiés.`);
  await db.query('UPDATE users SET is_admin = $2 WHERE id = $1', [rows[0].id, body.admin === true]);
  return { ok: true, username: rows[0].username, admin: body.admin === true };
}

function slugify(name) {
  const s = String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[łŁ]/g, 'l')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || 'carte';
}

function decodeImage(img, label) {
  if (!img || typeof img.data !== 'string') throw new HttpError(400, `Image ${label} manquante.`);
  const buf = Buffer.from(img.data, 'base64');
  if (!buf.length || buf.length > MAX_IMAGE) throw new HttpError(400, `Image ${label} trop lourde ou vide.`);
  let mime = null;
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') mime = 'image/webp';
  else if (buf[0] === 0xff && buf[1] === 0xd8) mime = 'image/jpeg';
  else if (buf.slice(1, 4).toString('ascii') === 'PNG') mime = 'image/png';
  if (!mime) throw new HttpError(400, `Format d'image ${label} non reconnu (WebP, JPEG ou PNG).`);
  return { buf, mime };
}

function validateCard(b, { creating }) {
  const out = {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 30) throw new HttpError(400, 'Le nom doit faire entre 1 et 30 caractères.');
  out.name = name;
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 99) throw new HttpError(400, 'La note doit être un nombre entier entre 1 et 99.');
  out.rating = rating;
  const position = typeof b.position === 'string' ? b.position.trim().toUpperCase() : '';
  if (!/^[\p{L}\p{N}]{1,8}$/u.test(position)) throw new HttpError(400, 'Le poste doit faire 1 à 8 lettres (ex. EQ, RQ, DIR).');
  out.position = position;
  const nation = typeof b.nation === 'string' ? b.nation.trim().toUpperCase() : '';
  if (nation && !/^[A-Z]{2}$/.test(nation)) throw new HttpError(400, 'Le pays doit être un code à 2 lettres (ex. FR).');
  out.nation = nation || null;
  const stats = {};
  for (const k of STAT_KEYS) {
    const v = Number(b.stats && b.stats[k]);
    if (!Number.isInteger(v) || v < 0 || v > 99) throw new HttpError(400, `La statistique ${k} doit être un nombre entier entre 0 et 99.`);
    stats[k] = v;
  }
  out.stats = stats;
  const rarity = !b.rarity || b.rarity === 'auto' ? rarityForRating(rating) : b.rarity;
  if (!BY_ID[rarity]) throw new HttpError(400, 'Rareté inconnue.');
  out.rarity = rarity;
  out.active = b.active !== false;
  if (creating || b.image) {
    out.full = decodeImage(b.image && b.image.full, 'grande');
    out.thumb = decodeImage(b.image && b.image.thumb, 'miniature');
  }
  // Carte fabriquée par le générateur : on garde la photo d'origine et les réglages pour pouvoir la redessiner.
  if (b.gen && typeof b.gen === 'object') {
    if (!out.full) throw new HttpError(400, 'Image de la carte manquante.');
    const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
    out.gen = { v: 1, zoom: num(b.gen.zoom, .3, 4, 1), x: num(b.gen.x, -1.5, 1.5, 0), y: num(b.gen.y, -1.5, 1.5, 0), cutout: b.gen.cutout === true };
    if (b.source) out.source = decodeImage(b.source, 'photo');
    else if (creating) throw new HttpError(400, 'Photo de la personne manquante.');
  }
  return out;
}

async function listCards(db) {
  invalidateCards();
  const cards = await allCards(db);
  const owners = await db.query('SELECT card_id, count(*)::int AS players, sum(quantity)::int AS copies FROM user_cards GROUP BY card_id');
  const byId = Object.fromEntries(owners.rows.map(r => [r.card_id, r]));
  const [players, openings] = await Promise.all([
    db.query('SELECT count(*)::int AS n FROM users'),
    db.query('SELECT count(*)::int AS n FROM booster_openings'),
  ]);
  return {
    cards: cards.map(c => ({ ...c, players: (byId[c.id] || {}).players || 0, copies: (byId[c.id] || {}).copies || 0 })),
    weights: getWeights(), defaultWeights: DEFAULT_WEIGHTS,
    ...publicConfig(cards.filter(c => c.active)),
    totals: { players: players.rows[0].n, openings: openings.rows[0].n },
  };
}

async function saveImages(c, id, v) {
  const list = [['full', v.full], ['thumb', v.thumb]];
  if (v.source) list.push(['source', v.source]);
  if (!v.gen) await c.query("DELETE FROM card_images WHERE card_id = $1 AND size = 'source'", [id]);
  for (const [size, img] of list) {
    await c.query(
      `INSERT INTO card_images (card_id, size, mime, data, updated_at) VALUES ($1,$2,$3,$4,now())
       ON CONFLICT (card_id, size) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`,
      [id, size, img.mime, img.buf]);
  }
}

async function createCard(db, body) {
  const v = validateCard(body, { creating: true });
  const base = slugify(v.name);
  const id = await db.tx(async c => {
    const taken = new Set((await c.query('SELECT id FROM cards WHERE id = $1 OR id LIKE $2 UNION SELECT id FROM deleted_cards WHERE id = $1 OR id LIKE $2', [base, base + '-%'])).rows.map(r => r.id));
    let id = base, n = 2;
    while (taken.has(id)) id = `${base}-${n++}`;
    const order = (await c.query('SELECT COALESCE(max(sort_order), 0) + 1 AS n FROM cards')).rows[0].n;
    await c.query(
      `INSERT INTO cards (id, name, rating, position, nation, rarity, stats, image, thumb, sort_order, active, image_version, gen)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'db','db',$8,$9,1,$10::jsonb)`,
      [id, v.name, v.rating, v.position, v.nation, v.rarity, v.stats, order, v.active, v.gen || null]);
    await saveImages(c, id, v);
    return id;
  });
  invalidateCards(); imageCache.clear();
  return { ok: true, id };
}

async function updateCard(db, id, body) {
  const v = validateCard(body, { creating: false });
  await db.tx(async c => {
    const cur = (await c.query('SELECT id FROM cards WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!cur) throw new HttpError(404, 'Carte introuvable.');
    await c.query(
      `UPDATE cards SET name=$2, rating=$3, position=$4, nation=$5, rarity=$6, stats=$7::jsonb, active=$8, updated_at=now()
       WHERE id=$1`, [id, v.name, v.rating, v.position, v.nation, v.rarity, v.stats, v.active]);
    if (v.full) {
      if (v.gen && !v.source) {
        const has = (await c.query("SELECT 1 FROM card_images WHERE card_id = $1 AND size = 'source'", [id])).rows.length;
        if (!has) throw new HttpError(400, 'Photo de la personne manquante.');
      }
      await saveImages(c, id, v);
      await c.query("UPDATE cards SET image='db', thumb='db', image_version = image_version + 1, gen = $2::jsonb WHERE id=$1", [id, v.gen || null]);
    }
  });
  invalidateCards(); imageCache.clear();
  return { ok: true, id };
}

async function saveWeights(db, body) {
  const w = {};
  for (const r of RARITIES) {
    const v = Number(body && body.weights && body.weights[r.id]);
    if (!Number.isFinite(v) || v < 0 || v > 1000) throw new HttpError(400, `Poids invalide pour ${r.label}.`);
    w[r.id] = v;
  }
  setWeights(w);
  const cards = await activeCards(db);
  const odds = publicConfig(cards).rarities;
  if (!odds.some(r => r.odds > 0)) { setWeights(DEFAULT_WEIGHTS); throw new HttpError(400, 'Au moins une rareté contenant des cartes doit avoir un poids supérieur à 0.'); }
  await db.query(`INSERT INTO settings (key, value, updated_at) VALUES ('rarity_weights', $1::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [w]);
  return { ok: true, weights: getWeights() };
}

// Petit cache mémoire des images stockées en base (limité à ~60 Mo).
const imageCache = new Map();
let cacheBytes = 0;
async function getImage(db, id, size) {
  const k = id + '|' + size;
  if (imageCache.has(k)) return imageCache.get(k);
  const { rows } = await db.query('SELECT mime, data FROM card_images WHERE card_id = $1 AND size = $2', [id, size]);
  const img = rows[0] || null;
  if (img) {
    if (cacheBytes + img.data.length > 60 * 1024 * 1024) { imageCache.clear(); cacheBytes = 0; }
    imageCache.set(k, img); cacheBytes += img.data.length;
  }
  return img;
}
imageCache.clear = (orig => function () { cacheBytes = 0; return orig.call(this); })(imageCache.clear);

async function deleteCard(db, id, body) {
  if (!body || body.confirm !== id) throw new HttpError(400, 'Suppression non confirmée.');
  const r = await db.tx(async c => {
    const cur = (await c.query('SELECT id, name FROM cards WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!cur) throw new HttpError(404, 'Carte introuvable.');
    const owners = (await c.query('SELECT count(*)::int AS n FROM user_cards WHERE card_id = $1', [id])).rows[0].n;
    await c.query('DELETE FROM opening_cards WHERE card_id = $1', [id]);
    await c.query('DELETE FROM user_cards WHERE card_id = $1', [id]);
    await c.query('DELETE FROM cards WHERE id = $1', [id]); // les images partent avec (ON DELETE CASCADE)
    await c.query('INSERT INTO deleted_cards (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET deleted_at = now()', [id]);
    return { ok: true, id, name: cur.name, playersAffected: owners };
  });
  invalidateCards(); imageCache.clear();
  return r;
}

module.exports = { deleteCard, isAdmin, isOwner, listAdmins, setAdmin, listCards, createCard, updateCard, saveWeights, getImage, slugify };
