'use strict';
/** Mots de passe (scrypt, salé) et sessions (jeton aléatoire, seul son empreinte est stockée). */
const crypto = require('crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const SESSION_DAYS = 60;
const COOKIE = 'cu_session';

function scrypt(password, salt, { N, r, p, keylen }) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? reject(e) : resolve(k)));
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  const [algo, N, r, p, salt, hash] = String(stored).split('$');
  if (algo !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'),
    { N: Number(N), r: Number(r), p: Number(p), keylen: expected.length });
  return crypto.timingSafeEqual(key, expected);
}

// Un hash factice pour que la durée de réponse soit identique quand le pseudo n'existe pas.
let dummyHash = null;
async function getDummyHash() { return dummyHash || (dummyHash = await hashPassword('mot-de-passe-factice')); }

const tokenHash = t => crypto.createHash('sha256').update(t).digest('hex');

async function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [tokenHash(token), userId, expires]);
  return { token, expires };
}

async function getSessionUser(db, token) {
  if (!token || token.length > 100) return null;
  const { rows } = await db.query(
    `SELECT u.id, u.username, u.created_at, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash(token)]);
  return rows[0] || null;
}

async function destroySession(db, token) {
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
}

function sessionCookie(token, expires, secure) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Expires=${expires.toUTCString()}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie(secure) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure ? '; Secure' : ''}`;
}

const USERNAME_RE = /^[\p{L}\p{N}_.\-]{3,20}$/u;
function validateUsername(u) {
  if (typeof u !== 'string') return 'Pseudonyme manquant.';
  u = u.trim();
  if (!USERNAME_RE.test(u)) return 'Le pseudonyme doit faire 3 à 20 caractères (lettres, chiffres, _ . -).';
  return null;
}
function validatePassword(p) {
  if (typeof p !== 'string' || p.length < 6) return 'Le mot de passe doit faire au moins 6 caractères.';
  if (p.length > 200) return 'Mot de passe trop long.';
  return null;
}
const usernameKey = u => u.trim().normalize('NFKC').toLowerCase();

module.exports = {
  COOKIE, hashPassword, verifyPassword, getDummyHash, createSession, getSessionUser, destroySession,
  sessionCookie, clearCookie, validateUsername, validatePassword, usernameKey,
};
