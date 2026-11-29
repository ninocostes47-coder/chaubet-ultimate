'use strict';
/** Amis : demandes (à accepter), liste d'amis, consultation de la collection d'un ami. */
const { HttpError, activeCards } = require('./api');
const { BY_ID } = require('./rarities');
const auth = require('./auth');
const { avatarMap } = require('./avatars');
const { isAdmin } = require('./admin');

async function findUser(db, username) {
  if (typeof username !== 'string' || !username.trim()) throw new HttpError(400, 'Indique un pseudonyme.');
  const { rows } = await db.query('SELECT id, username, is_admin FROM users WHERE username_key = $1', [auth.usernameKey(username)]);
  if (!rows[0]) throw new HttpError(404, `Aucun joueur ne s'appelle « ${username.trim().slice(0, 30)} ».`);
  return rows[0];
}

async function areFriends(db, a, b) {
  const { rows } = await db.query(
    `SELECT 1 FROM friend_requests WHERE status = 'accepted'
     AND ((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1))`, [a, b]);
  return rows.length > 0;
}

/** Statistiques de collection pour une liste de joueurs (une seule requête). */
async function statsFor(db, userIds) {
  if (!userIds.length) return {};
  const cards = await activeCards(db);
  const active = new Set(cards.map(c => c.id));
  const arr = '{' + userIds.join(',') + '}';
  const [coll, opened] = await Promise.all([
    db.query(`SELECT uc.user_id, uc.card_id, uc.quantity, c.rarity, c.rating FROM user_cards uc JOIN cards c ON c.id = uc.card_id
              WHERE uc.user_id = ANY($1::bigint[])`, [arr]),
    db.query('SELECT user_id, total_opened FROM booster_stock WHERE user_id = ANY($1::bigint[])', [arr]),
  ]);
  const out = {};
  for (const id of userIds) out[id] = { distinct: 0, total: 0, rarest: null, boostersOpened: 0 };
  for (const r of coll.rows) {
    const s = out[r.user_id];
    s.total += r.quantity;
    if (active.has(r.card_id)) s.distinct++;
    const better = !s.rarest || (BY_ID[r.rarity].rank > BY_ID[s.rarest.rarity].rank)
      || (BY_ID[r.rarity].rank === BY_ID[s.rarest.rarity].rank && r.rating > s.rarest.rating);
    if (better) s.rarest = { cardId: r.card_id, rarity: r.rarity, rating: r.rating };
  }
  for (const r of opened.rows) out[r.user_id].boostersOpened = r.total_opened;
  for (const id of userIds) {
    const s = out[id];
    s.completion = cards.length ? Math.round(s.distinct / cards.length * 1000) / 10 : 0;
    s.rarestCardId = s.rarest ? s.rarest.cardId : null;
    delete s.rarest;
  }
  return out;
}

async function list(db, me) {
  const { rows } = await db.query(
    `SELECT fr.id, fr.from_id, fr.to_id, fr.status, fr.created_at, fr.responded_at,
            uf.username AS from_name, ut.username AS to_name
     FROM friend_requests fr JOIN users uf ON uf.id = fr.from_id JOIN users ut ON ut.id = fr.to_id
     WHERE fr.from_id = $1 OR fr.to_id = $1 ORDER BY fr.created_at DESC`, [me.id]);
  const friends = [], incoming = [], outgoing = [];
  for (const r of rows) {
    const mine = String(r.from_id) === String(me.id);
    const other = mine ? { id: r.to_id, username: r.to_name } : { id: r.from_id, username: r.from_name };
    if (r.status === 'accepted') friends.push({ ...other, since: r.responded_at || r.created_at });
    else if (mine) outgoing.push({ requestId: r.id, userId: other.id, username: other.username, at: r.created_at });
    else incoming.push({ requestId: r.id, userId: other.id, username: other.username, at: r.created_at });
  }
  const ids = [me.id, ...friends.map(f => f.id), ...incoming.map(r => r.userId), ...outgoing.map(r => r.userId)];
  const [stats, av, adm] = await Promise.all([statsFor(db, [me.id, ...friends.map(f => f.id)]), avatarMap(db, ids),
    db.query('SELECT id, is_admin FROM users WHERE id = ANY($1::bigint[])', ['{' + ids.join(',') + '}'])]);
  const flags = Object.fromEntries(adm.rows.map(r => [String(r.id), r.is_admin]));
  const look = (id, username) => ({ avatarUrl: av[String(id)] || null, isAdmin: isAdmin({ username, is_admin: flags[String(id)] }) });
  for (const r of incoming) Object.assign(r, look(r.userId, r.username));
  for (const r of outgoing) Object.assign(r, look(r.userId, r.username));
  const cards = await activeCards(db);
  return {
    catalogSize: cards.length,
    me: { username: me.username, ...look(me.id, me.username), ...stats[me.id] },
    friends: friends.map(f => ({ username: f.username, since: f.since, ...look(f.id, f.username), ...stats[f.id] }))
      .sort((a, b) => b.completion - a.completion || b.total - a.total),
    incoming: incoming.map(({ userId, ...r }) => r), outgoing: outgoing.map(({ userId, ...r }) => r),
  };
}

async function request(db, me, body) {
  const target = await findUser(db, body && body.username);
  if (String(target.id) === String(me.id)) throw new HttpError(400, 'Tu ne peux pas t\'ajouter toi-même 😉');
  return db.tx(async c => {
    const existing = (await c.query(
      `SELECT id, from_id, status FROM friend_requests
       WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1) FOR UPDATE`, [me.id, target.id])).rows[0];
    if (existing && existing.status === 'accepted') throw new HttpError(409, `${target.username} est déjà ton ami.`);
    if (existing && String(existing.from_id) === String(me.id)) throw new HttpError(409, `Demande déjà envoyée à ${target.username}.`);
    if (existing) {
      // L'autre t'avait déjà invité : la demande croisée vaut acceptation.
      await c.query("UPDATE friend_requests SET status = 'accepted', responded_at = now() WHERE id = $1", [existing.id]);
      return { ok: true, status: 'accepted', username: target.username };
    }
    await c.query("INSERT INTO friend_requests (from_id, to_id, status) VALUES ($1, $2, 'pending')", [me.id, target.id]);
    return { ok: true, status: 'pending', username: target.username };
  });
}

async function respond(db, me, body) {
  const id = Number(body && body.requestId);
  if (!Number.isInteger(id)) throw new HttpError(400, 'Demande invalide.');
  const { rows } = await db.query("SELECT id FROM friend_requests WHERE id = $1 AND to_id = $2 AND status = 'pending'", [id, me.id]);
  if (!rows[0]) throw new HttpError(404, 'Cette demande n\'existe plus.');
  if (body.accept === true) {
    await db.query("UPDATE friend_requests SET status = 'accepted', responded_at = now() WHERE id = $1", [id]);
    return { ok: true, status: 'accepted' };
  }
  await db.query('DELETE FROM friend_requests WHERE id = $1', [id]);
  return { ok: true, status: 'declined' };
}

/** Retire un ami, ou annule une demande envoyée. */
async function remove(db, me, body) {
  const target = await findUser(db, body && body.username);
  const r = await db.query(
    `DELETE FROM friend_requests WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)`, [me.id, target.id]);
  if (!r.rowCount) throw new HttpError(404, 'Rien à retirer.');
  return { ok: true };
}

async function friendCollection(db, me, username) {
  const target = await findUser(db, username);
  if (String(target.id) !== String(me.id) && !(await areFriends(db, me.id, target.id))) {
    throw new HttpError(403, `Tu dois être ami avec ${target.username} pour voir sa collection.`);
  }
  const { rows } = await db.query('SELECT card_id, quantity FROM user_cards WHERE user_id = $1', [target.id]);
  const stats = (await statsFor(db, [target.id]))[target.id];
  const av = await avatarMap(db, [target.id]);
  return { username: target.username, avatarUrl: av[String(target.id)] || null, isAdmin: isAdmin(target), owned: rows.map(r => ({ cardId: r.card_id, quantity: r.quantity })), ...stats };
}

async function pendingCount(db, me) {
  const { rows } = await db.query("SELECT count(*)::int AS n FROM friend_requests WHERE to_id = $1 AND status = 'pending'", [me.id]);
  return rows[0].n;
}

module.exports = { list, request, respond, remove, friendCollection, pendingCount };
