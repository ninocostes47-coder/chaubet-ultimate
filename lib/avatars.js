'use strict';
/** Photos de profil : petites images carrées stockées en base. */
const { HttpError } = require('./api');

const MAX = 400 * 1024;

function detect(buf) {
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.slice(1, 4).toString('ascii') === 'PNG') return 'image/png';
  return null;
}

/** Adresse publique de la photo d'un joueur (null s'il n'en a pas). */
function avatarUrl(userId, updatedAt) {
  if (!updatedAt) return null;
  return `/img/avatars/${userId}?v=${new Date(updatedAt).getTime().toString(36)}`;
}

async function avatarMap(db, userIds) {
  if (!userIds.length) return {};
  const { rows } = await db.query('SELECT user_id, updated_at FROM user_avatars WHERE user_id = ANY($1::bigint[])', ['{' + userIds.join(',') + '}']);
  return Object.fromEntries(rows.map(r => [String(r.user_id), avatarUrl(r.user_id, r.updated_at)]));
}

async function save(db, user, body) {
  if (body && body.remove === true) {
    await db.query('DELETE FROM user_avatars WHERE user_id = $1', [user.id]);
    cache.delete(String(user.id));
    return { ok: true, avatarUrl: null };
  }
  const data = body && body.image && body.image.data;
  if (typeof data !== 'string') throw new HttpError(400, 'Image manquante.');
  const buf = Buffer.from(data, 'base64');
  if (!buf.length || buf.length > MAX) throw new HttpError(400, 'Image trop lourde.');
  const mime = detect(buf);
  if (!mime) throw new HttpError(400, 'Format d\'image non reconnu (WebP, JPEG ou PNG).');
  const { rows } = await db.query(
    `INSERT INTO user_avatars (user_id, mime, data, updated_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()
     RETURNING updated_at`, [user.id, mime, buf]);
  cache.delete(String(user.id));
  return { ok: true, avatarUrl: avatarUrl(user.id, rows[0].updated_at) };
}

const cache = new Map();
async function get(db, userId) {
  const k = String(userId);
  if (cache.has(k)) return cache.get(k);
  const { rows } = await db.query('SELECT mime, data FROM user_avatars WHERE user_id = $1', [userId]);
  const img = rows[0] || null;
  if (img) { if (cache.size > 300) cache.clear(); cache.set(k, img); }
  return img;
}

module.exports = { save, get, avatarMap, avatarUrl };
