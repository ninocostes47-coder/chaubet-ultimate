'use strict';
/**
 * CHAUBET ULTIMATE — serveur web.
 * Aucune dépendance externe : uniquement Node.js (>= 20) et une base PostgreSQL (DATABASE_URL).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const db = require('./lib/db');
const api = require('./lib/api');
const auth = require('./lib/auth');
const admin = require('./lib/admin');
const friends = require('./lib/friends');
const avatars = require('./lib/avatars');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const PROD = process.env.NODE_ENV === 'production';
const VERSION = require('./package.json').version + '-' + Date.now().toString(36);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.webmanifest', '.txt']);

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
if (PROD) SECURITY_HEADERS['Strict-Transport-Security'] = 'max-age=31536000';

// ---------- utilitaires ----------
function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}
function sendJson(req, res, status, data, headers = {}) {
  let body = Buffer.from(JSON.stringify(data));
  const h = { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...headers };
  if (body.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    body = zlib.gzipSync(body); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding';
  }
  send(res, status, body, h);
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
}
function isSecure(req) { return PROD || req.headers['x-forwarded-proto'] === 'https'; }

function readJson(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    const type = req.headers['content-type'] || '';
    if (!type.startsWith('application/json')) return reject(new api.HttpError(415, 'Format de requête invalide.'));
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new api.HttpError(413, 'Requête trop volumineuse.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); resolve(v && typeof v === 'object' ? v : {}); }
      catch (_) { reject(new api.HttpError(400, 'JSON invalide.')); }
    });
    req.on('error', reject);
  });
}

// Limitation simple des tentatives de connexion/inscription (en mémoire).
const attempts = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter(t => t > now - windowMs);
  if (list.length >= max) throw new api.HttpError(429, 'Trop de tentatives. Réessaie dans quelques minutes.');
  list.push(now); attempts.set(key, list);
}
setInterval(() => {
  const limit = Date.now() - 3600_000;
  for (const [k, v] of attempts) if (!v.some(t => t > limit)) attempts.delete(k);
}, 600_000).unref();

// ---------- fichiers statiques ----------
const staticCache = new Map();
function loadStatic(file) {
  let entry = staticCache.get(file);
  if (entry) return entry;
  const ext = path.extname(file).toLowerCase();
  let data = fs.readFileSync(file);
  if (ext === '.html') data = Buffer.from(data.toString('utf8').replace(/\{\{v\}\}/g, VERSION));
  entry = { data, ext, etag: '"' + crypto.createHash('sha1').update(data).digest('base64').slice(0, 16) + '"' };
  if (COMPRESSIBLE.has(ext)) entry.gz = zlib.gzipSync(data, { level: 9 });
  if (staticCache.size < 500) staticCache.set(file, entry);
  return entry;
}

function serveStatic(req, res, urlPath, query) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch (_) { return send(res, 400, 'Bad request'); }
  if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // application à page unique
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Introuvable', { 'Content-Type': 'text/plain; charset=utf-8' });
  const entry = loadStatic(file);
  const headers = { 'Content-Type': MIME[entry.ext] || 'application/octet-stream', ETag: entry.etag };
  if (entry.ext === '.html') headers['Cache-Control'] = 'no-cache';
  else if (query.has('v')) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  else headers['Cache-Control'] = 'public, max-age=86400';
  if (req.headers['if-none-match'] === entry.etag) return send(res, 304, null, headers);
  let body = entry.data;
  if (entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    body = entry.gz; headers['Content-Encoding'] = 'gzip'; headers.Vary = 'Accept-Encoding';
  }
  if (req.method === 'HEAD') return send(res, 200, null, headers);
  send(res, 200, body, headers);
}

// ---------- API ----------
async function handleApi(pool, req, res, route) {
  const cookies = parseCookies(req);
  const token = cookies[auth.COOKIE];
  const user = token ? await auth.getSessionUser(pool, token) : null;
  const method = req.method;

  // Protection CSRF : toute écriture doit venir de notre propre page (en-tête personnalisé + JSON).
  if (method !== 'GET' && req.headers['x-requested-with'] !== 'chaubet') throw new api.HttpError(403, 'Requête refusée.');
  const needUser = () => { if (!user) throw new api.HttpError(401, 'Connecte-toi pour continuer.'); };

  if (method === 'GET' && route === '/api/cards') {
    const all = await api.allCards(pool);
    const active = all.filter(c => c.active);
    // Les cartes retirées restent envoyées (marquées inactive) pour s'afficher dans les collections de ceux qui les ont.
    return sendJson(req, res, 200, { cards: all, ...api.publicConfig(active) }, { 'Cache-Control': 'no-cache' });
  }
  if (method === 'GET' && route === '/api/me') {
    const me = await api.me(pool, user);
    if (me.user) {
      me.user.isAdmin = admin.isAdmin(user);
      me.user.isOwner = admin.isOwner(user);
      me.user.pendingFriends = await friends.pendingCount(pool, user);
      me.user.avatarUrl = (await avatars.avatarMap(pool, [user.id]))[String(user.id)] || null;
    }
    return sendJson(req, res, 200, me);
  }
  if (method === 'POST' && route === '/api/me/avatar') {
    needUser();
    rateLimit('av:' + user.id, 20, 600_000);
    return sendJson(req, res, 200, await avatars.save(pool, user, await readJson(req, 1024 * 1024)));
  }
  if (route === '/api/friends' || route.startsWith('/api/friends/')) {
    needUser();
    if (method === 'GET' && route === '/api/friends') return sendJson(req, res, 200, await friends.list(pool, user));
    if (method === 'POST' && route === '/api/friends/request') { rateLimit('fr:' + user.id, 30, 600_000); return sendJson(req, res, 200, await friends.request(pool, user, await readJson(req))); }
    if (method === 'POST' && route === '/api/friends/respond') return sendJson(req, res, 200, await friends.respond(pool, user, await readJson(req)));
    if (method === 'POST' && route === '/api/friends/remove') return sendJson(req, res, 200, await friends.remove(pool, user, await readJson(req)));
    const fm = route.match(/^\/api\/friends\/u\/([^/]{1,80})$/);
    if (method === 'GET' && fm) {
      let name; try { name = decodeURIComponent(fm[1]); } catch (_) { throw new api.HttpError(400, 'Pseudonyme invalide.'); }
      return sendJson(req, res, 200, await friends.friendCollection(pool, user, name));
    }
    throw new api.HttpError(404, 'Route inconnue.');
  }
  if (route.startsWith('/api/admin/')) {
    needUser();
    if (!admin.isAdmin(user)) throw new api.HttpError(403, 'Réservé à l\'administrateur.');
    if (route === '/api/admin/admins') {
      if (!admin.isOwner(user)) throw new api.HttpError(403, 'Seul le propriétaire du jeu peut gérer les admins.');
      if (method === 'GET') return sendJson(req, res, 200, await admin.listAdmins(pool));
      if (method === 'POST') return sendJson(req, res, 200, await admin.setAdmin(pool, await readJson(req)));
    }
    if (method === 'GET' && route === '/api/admin/cards') return sendJson(req, res, 200, await admin.listCards(pool));
    if (method === 'POST' && route === '/api/admin/cards') return sendJson(req, res, 201, await admin.createCard(pool, await readJson(req, 14 * 1024 * 1024)));
    const dm = route.match(/^\/api\/admin\/cards\/([a-z0-9-]{1,60})\/delete$/);
    if (method === 'POST' && dm) return sendJson(req, res, 200, await admin.deleteCard(pool, dm[1], await readJson(req)));
    const m = route.match(/^\/api\/admin\/cards\/([a-z0-9-]{1,60})$/);
    if (method === 'POST' && m) return sendJson(req, res, 200, await admin.updateCard(pool, m[1], await readJson(req, 14 * 1024 * 1024)));
    if (method === 'POST' && route === '/api/admin/weights') return sendJson(req, res, 200, await admin.saveWeights(pool, await readJson(req)));
    throw new api.HttpError(404, 'Route inconnue.');
  }
  if (method === 'POST' && route === '/api/auth/register') {
    rateLimit('reg:' + clientIp(req), 10, 3600_000);
    const { user: u, session } = await api.register(pool, await readJson(req));
    return sendJson(req, res, 201, { ok: true, username: u.username },
      { 'Set-Cookie': auth.sessionCookie(session.token, session.expires, isSecure(req)) });
  }
  if (method === 'POST' && route === '/api/auth/login') {
    rateLimit('login:' + clientIp(req), 20, 600_000);
    const { user: u, session } = await api.login(pool, await readJson(req));
    return sendJson(req, res, 200, { ok: true, username: u.username },
      { 'Set-Cookie': auth.sessionCookie(session.token, session.expires, isSecure(req)) });
  }
  if (method === 'POST' && route === '/api/auth/logout') {
    await auth.destroySession(pool, token);
    return sendJson(req, res, 200, { ok: true }, { 'Set-Cookie': auth.clearCookie(isSecure(req)) });
  }
  if (method === 'GET' && route === '/api/collection') { needUser(); return sendJson(req, res, 200, await api.collection(pool, user)); }
  if (method === 'GET' && route === '/api/profile') { needUser(); return sendJson(req, res, 200, await api.profile(pool, user)); }
  if (method === 'POST' && route === '/api/boosters/open') {
    needUser();
    rateLimit('open:' + user.id, 30, 60_000);
    return sendJson(req, res, 200, await api.openBooster(pool, user, await readJson(req)));
  }
  throw new api.HttpError(404, 'Route inconnue.');
}

async function start() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('\n❌ DATABASE_URL manquant. Ajoute l\'adresse de ta base PostgreSQL (voir README).\n');
    process.exit(1);
  }
  const pool = await db.init(url, ROOT);
  console.log('✅ Base de données prête.');

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
      if (u.pathname === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });
      if (u.pathname.startsWith('/api/')) return await handleApi(pool, req, res, u.pathname);
      const am = u.pathname.match(/^\/img\/avatars\/(\d{1,18})$/);
      if (am) {
        const img = await avatars.get(pool, am[1]);
        if (!img) return send(res, 404, 'Introuvable', { 'Content-Type': 'text/plain; charset=utf-8' });
        return send(res, 200, req.method === 'HEAD' ? null : img.data, { 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
      }
      const im = u.pathname.match(/^\/img\/cards\/([a-z0-9-]{1,60})\/(full|thumb|source)$/);
      if (im) {
        const img = await admin.getImage(pool, im[1], im[2]);
        if (!img) return send(res, 404, 'Introuvable', { 'Content-Type': 'text/plain; charset=utf-8' });
        return send(res, 200, req.method === 'HEAD' ? null : img.data, { 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      return serveStatic(req, res, u.pathname, u.searchParams);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(new Date().toISOString(), req.method, u.pathname, e);
      if (!res.headersSent) sendJson(req, res, status, { error: status >= 500 ? 'Erreur du serveur, réessaie.' : e.message });
    }
  });
  server.keepAliveTimeout = 65_000;
  server.listen(PORT, () => console.log(`🎴 CHAUBET ULTIMATE en ligne sur le port ${PORT}`));
  const stop = () => { server.close(); pool.end().finally(() => process.exit(0)); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}

start().catch(e => { console.error('Démarrage impossible :', e); process.exit(1); });
