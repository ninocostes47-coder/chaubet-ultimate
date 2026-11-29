'use strict';
/** Schéma de la base et synchronisation des cartes. Ne supprime JAMAIS de données. */
const fs = require('fs');
const path = require('path');
const { Pool } = require('./pg');
const { BY_ID, rarityForRating, setWeights } = require('./rarities');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id              BIGSERIAL PRIMARY KEY,
  username        TEXT NOT NULL,
  username_key    TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  welcome_granted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at   TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS cards (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 99),
  position    TEXT NOT NULL,
  nation      TEXT,
  rarity      TEXT NOT NULL,
  stats       JSONB NOT NULL,
  image       TEXT NOT NULL,
  thumb       TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE cards ADD COLUMN IF NOT EXISTS image_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cards ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE cards ADD COLUMN IF NOT EXISTS seed_rev INTEGER NOT NULL DEFAULT 1;

-- Images des cartes ajoutées depuis la page Admin (stockées en base, donc jamais perdues).
CREATE TABLE IF NOT EXISTS card_images (
  card_id    TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  size       TEXT NOT NULL CHECK (size IN ('full', 'thumb')),
  mime       TEXT NOT NULL,
  data       BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (card_id, size)
);

ALTER TABLE cards ADD COLUMN IF NOT EXISTS gen JSONB;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- Cartes supprimées depuis la page Admin : elles ne sont plus jamais recréées depuis data/cards.json.
CREATE TABLE IF NOT EXISTS deleted_cards (
  id         TEXT PRIMARY KEY,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE card_images DROP CONSTRAINT IF EXISTS card_images_size_check;
ALTER TABLE card_images ADD CONSTRAINT card_images_size_check CHECK (size IN ('full', 'thumb', 'source'));

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_avatars (
  user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL,
  data       BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id           BIGSERIAL PRIMARY KEY,
  from_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  CHECK (from_id <> to_id),
  UNIQUE (from_id, to_id)
);
CREATE INDEX IF NOT EXISTS friend_requests_to_idx ON friend_requests(to_id, status);

CREATE TABLE IF NOT EXISTS booster_stock (
  user_id      BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  available    INTEGER NOT NULL CHECK (available >= 0),
  regen_anchor TIMESTAMPTZ,
  total_opened INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS user_cards (
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id           TEXT NOT NULL REFERENCES cards(id),
  quantity          INTEGER NOT NULL CHECK (quantity >= 1),
  first_obtained_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_obtained_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, card_id)
);

CREATE TABLE IF NOT EXISTS booster_openings (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  opened_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_key)
);
CREATE INDEX IF NOT EXISTS booster_openings_user_idx ON booster_openings(user_id, opened_at DESC);

CREATE TABLE IF NOT EXISTS opening_cards (
  opening_id BIGINT NOT NULL REFERENCES booster_openings(id) ON DELETE CASCADE,
  slot       SMALLINT NOT NULL,
  card_id    TEXT NOT NULL REFERENCES cards(id),
  rarity     TEXT NOT NULL,
  is_new     BOOLEAN NOT NULL,
  PRIMARY KEY (opening_id, slot)
);
`;

function loadCardFile(root) {
  const file = path.join(root, 'data', 'cards.json');
  const { cards } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ids = new Set();
  return cards.map((c, i) => {
    if (!c.id || ids.has(c.id)) throw new Error(`cards.json : id manquant ou en double (${c.id})`);
    ids.add(c.id);
    const rarity = c.rarity || rarityForRating(c.rating);
    if (!BY_ID[rarity]) throw new Error(`cards.json : rareté inconnue "${rarity}" pour ${c.id}`);
    const img = path.join(root, 'public', 'cards', c.image);
    if (!fs.existsSync(img)) throw new Error(`cards.json : image introuvable pour ${c.id} (${c.image})`);
    const thumbPath = path.join(root, 'public', 'cards', 'thumbs', c.image);
    return {
      id: c.id, name: c.name, rating: c.rating, position: c.position, nation: c.nation || null,
      rarity, stats: c.stats, image: c.image,
      thumb: c.thumb || (fs.existsSync(thumbPath) ? 'thumbs/' + c.image : c.image),
      sort_order: i,
      rev: Number.isInteger(c.rev) && c.rev > 0 ? c.rev : 1,
    };
  });
}

async function init(databaseUrl, root) {
  const pool = new Pool(databaseUrl, { max: Number(process.env.DB_POOL_SIZE || 5) });
  await pool.exec(SCHEMA);
  // Le fichier data/cards.json sert de point de départ : une carte n'est ajoutée que si elle n'existe pas.
  // Exception : si son numéro 'rev' est plus grand que celui en base, elle est mise à jour (nouvelle image, stats…).
  // Les modifications faites depuis la page Admin ne sont donc jamais écrasées par erreur.
  const deleted = new Set((await pool.query('SELECT id FROM deleted_cards')).rows.map(r => r.id));
  const cards = loadCardFile(root).filter(k => !deleted.has(k.id));
  await pool.tx(async c => {
    for (const k of cards) {
      await c.query(
        `INSERT INTO cards (id, name, rating, position, nation, rarity, stats, image, thumb, sort_order, active, seed_rev)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,TRUE,$11)
         ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, rating=EXCLUDED.rating, position=EXCLUDED.position,
           nation=EXCLUDED.nation, rarity=EXCLUDED.rarity, stats=EXCLUDED.stats, image=EXCLUDED.image, thumb=EXCLUDED.thumb,
           active=TRUE, seed_rev=EXCLUDED.seed_rev, image_version=cards.image_version + 1, updated_at=now()
         WHERE cards.seed_rev < EXCLUDED.seed_rev`,
        [k.id, k.name, k.rating, k.position, k.nation, k.rarity, k.stats, k.image, k.thumb, k.sort_order, k.rev]);
    }
  });
  const w = await pool.query("SELECT value FROM settings WHERE key = 'rarity_weights'");
  if (w.rows[0]) setWeights(w.rows[0].value);
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');
  return pool;
}

module.exports = { init, SCHEMA, loadCardFile };
