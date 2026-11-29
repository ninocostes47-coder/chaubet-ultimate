'use strict';
/**
 * Tests de bout en bout : vrai serveur + vraie base PostgreSQL.
 * Lancer avec : TEST_DATABASE_URL=postgres://user:mdp@hote:port/postgres npm test
 * (une base temporaire "chaubet_test" est créée puis utilisée).
 */
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const path = require('path');
const { Pool } = require('../lib/pg');

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const skip = !ADMIN_URL && 'TEST_DATABASE_URL non défini';

function dbUrl(name) { const u = new URL(ADMIN_URL); u.pathname = '/' + name; return u.toString(); }
const PORT = 4100 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let server, db;

async function startServer() {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, DATABASE_URL: dbUrl('chaubet_test'), PORT: String(PORT), NODE_ENV: 'test', ADMIN_USERS: 'Alice, autre' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', d => { log += d; }); server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(BASE + '/healthz'); if (r.ok) return; } catch (_) { /* attente */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Le serveur ne démarre pas :\n' + log);
}
async function stopServer() {
  if (!server) return;
  const done = new Promise(r => server.once('exit', r));
  server.kill('SIGTERM'); await done; server = null;
}

class Client {
  constructor() { this.cookie = ''; }
  async req(method, p, body, { csrf = true } = {}) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; if (csrf) headers['X-Requested-With'] = 'chaubet'; }
    const r = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    let data = null; try { data = await r.json(); } catch (_) { /* rien */ }
    return { status: r.status, data, headers: r.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b, o) { return this.req('POST', p, b ?? {}, o); }
}
const key = () => require('crypto').randomUUID();

test('CHAUBET ULTIMATE — API complète', { skip, timeout: 120_000 }, async t => {
  const admin = new Pool(ADMIN_URL, { max: 1 });
  await admin.query('DROP DATABASE IF EXISTS chaubet_test WITH (FORCE)');
  await admin.query('CREATE DATABASE chaubet_test');
  await admin.end();
  db = new Pool(dbUrl('chaubet_test'), { max: 2 });
  await startServer();

  const A = new Client();
  let userA;

  await t.test('catalogue public des 25 cartes, sans connexion', async () => {
    const r = await new Client().get('/api/cards');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.cards.length, 25);
    const by = Object.fromEntries(r.data.cards.map(c => [c.id, c]));
    assert.strictEqual(by.amine.rarity, 'rouge');
    assert.strictEqual(by.sacha.nation, 'DE'); assert.strictEqual(by.sacha.rating, 86);
    assert.strictEqual(by.soueba.rarity, 'bleu'); assert.strictEqual(by.nono.rarity, 'rouge');
    assert.strictEqual(by.aristide.rarity, 'bleu');
    assert.strictEqual(by.elom.rarity, 'bronze');
    assert.strictEqual(by.thomas.rarity, 'or_brillant');
    assert.deepStrictEqual(Object.keys(by.rim.stats).sort(), ['CONT', 'CUIS', 'OAT', 'PC', 'PLG', 'VIT']);
    const sum = r.data.rarities.reduce((s, x) => s + x.odds, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
  });

  await t.test('inscription : 3 boosters de bienvenue', async () => {
    const r = await A.post('/api/auth/register', { username: 'Alice', password: 'secret123' });
    assert.strictEqual(r.status, 201);
    assert.match(r.headers.get('set-cookie'), /HttpOnly/);
    const me = await A.get('/api/me');
    assert.strictEqual(me.data.user.username, 'Alice');
    assert.strictEqual(me.data.boosters.available, 3);
    userA = (await db.query("SELECT id, password_hash FROM users WHERE username_key='alice'")).rows[0];
    assert.match(userA.password_hash, /^scrypt\$/);
    assert.ok(!userA.password_hash.includes('secret123'));
  });

  await t.test('pseudonyme unique (insensible à la casse) et validations', async () => {
    assert.strictEqual((await new Client().post('/api/auth/register', { username: 'ALICE', password: 'autre123' })).status, 409);
    assert.strictEqual((await new Client().post('/api/auth/register', { username: 'ab', password: 'autre123' })).status, 400);
    assert.strictEqual((await new Client().post('/api/auth/register', { username: 'Bob', password: '123' })).status, 400);
    assert.strictEqual((await new Client().post('/api/auth/register', { username: '<script>', password: 'abcdef' })).status, 400);
  });

  await t.test('routes protégées et protection CSRF', async () => {
    const anon = new Client();
    assert.strictEqual((await anon.get('/api/collection')).status, 401);
    assert.strictEqual((await anon.get('/api/profile')).status, 401);
    assert.strictEqual((await anon.post('/api/boosters/open', { requestKey: key() })).status, 401);
    assert.strictEqual((await A.post('/api/boosters/open', { requestKey: key() }, { csrf: false })).status, 403);
    assert.strictEqual((await A.post('/api/boosters/open', { requestKey: 'x' })).status, 400);
  });

  let opened = [];
  await t.test('ouverture : 5 cartes, stock décrémenté, refus sans booster', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await A.post('/api/boosters/open', { requestKey: key() });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.cards.length, 5);
      assert.strictEqual(r.data.boosters.available, 2 - i);
      opened.push(...r.data.cards);
    }
    const r = await A.post('/api/boosters/open', { requestKey: key() });
    assert.strictEqual(r.status, 409);
  });

  await t.test('doublons et collection comptabilisés correctement', async () => {
    const coll = (await A.get('/api/collection')).data.owned;
    const total = coll.reduce((s, c) => s + c.quantity, 0);
    assert.strictEqual(total, 15);
    const expected = {};
    for (const c of opened) expected[c.cardId] = (expected[c.cardId] || 0) + 1;
    for (const c of coll) assert.strictEqual(c.quantity, expected[c.cardId], c.cardId);
    // « nouvelle » uniquement à la première apparition
    const seen = new Set();
    for (const c of opened) { assert.strictEqual(c.isNew, !seen.has(c.cardId)); seen.add(c.cardId); }
    const dbCount = (await db.query('SELECT count(*)::int n FROM opening_cards oc JOIN booster_openings o ON o.id = oc.opening_id WHERE o.user_id = $1', [userA.id])).rows[0].n;
    assert.strictEqual(dbCount, 15);
  });

  await t.test('double clic : la même requête ne consomme pas deux boosters', async () => {
    await db.query('UPDATE booster_stock SET available = 2, regen_anchor = now() WHERE user_id = $1', [userA.id]);
    const k = key();
    const r1 = await A.post('/api/boosters/open', { requestKey: k });
    const r2 = await A.post('/api/boosters/open', { requestKey: k });
    assert.strictEqual(r1.status, 200); assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.data.replay, true);
    assert.deepStrictEqual(r2.data.cards.map(c => c.cardId), r1.data.cards.map(c => c.cardId));
    assert.strictEqual((await A.get('/api/me')).data.boosters.available, 1);
  });

  await t.test('ouvertures simultanées : impossible de dépasser le stock', async () => {
    await db.query('UPDATE booster_stock SET available = 2, regen_anchor = now() WHERE user_id = $1', [userA.id]);
    const before = (await db.query('SELECT total_opened FROM booster_stock WHERE user_id = $1', [userA.id])).rows[0].total_opened;
    const res = await Promise.all(Array.from({ length: 8 }, () => A.post('/api/boosters/open', { requestKey: key() })));
    assert.strictEqual(res.filter(r => r.status === 200).length, 2);
    assert.strictEqual(res.filter(r => r.status === 409).length, 6);
    const after = (await db.query('SELECT available, total_opened FROM booster_stock WHERE user_id = $1', [userA.id])).rows[0];
    assert.strictEqual(after.available, 0);
    assert.strictEqual(after.total_opened, before + 2);
  });

  await t.test('régénération en temps réel : +1 toutes les 3 h, maximum 5', async () => {
    await db.query("UPDATE booster_stock SET available = 0, regen_anchor = now() - interval '3 hours 10 minutes' WHERE user_id = $1", [userA.id]);
    let me = (await A.get('/api/me')).data.boosters;
    assert.strictEqual(me.available, 1);
    assert.ok(me.nextInMs > 2.8 * 3600_000 && me.nextInMs <= 2.84 * 3600_000, String(me.nextInMs));
    await db.query("UPDATE booster_stock SET available = 1, regen_anchor = now() - interval '40 hours' WHERE user_id = $1", [userA.id]);
    me = (await A.get('/api/me')).data.boosters;
    assert.strictEqual(me.available, 5);
    assert.strictEqual(me.nextInMs, null);
    const r = await A.post('/api/boosters/open', { requestKey: key() });
    assert.strictEqual(r.data.boosters.available, 4);
    assert.ok(r.data.boosters.nextInMs > 3 * 3600_000 - 60_000);
  });

  await t.test('le cadeau de bienvenue n\'est donné qu\'une fois', async () => {
    const before = (await A.get('/api/me')).data.boosters.available;
    const B = new Client();
    const r = await B.post('/api/auth/login', { username: 'alice', password: 'secret123' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await B.get('/api/me')).data.boosters.available, before);
    assert.strictEqual((await new Client().post('/api/auth/login', { username: 'alice', password: 'mauvais' })).status, 401);
  });

  await t.test('profil', async () => {
    const p = (await A.get('/api/profile')).data;
    const coll = (await A.get('/api/collection')).data.owned;
    assert.strictEqual(p.username, 'Alice');
    assert.strictEqual(p.totalCards, coll.reduce((s, c) => s + c.quantity, 0));
    assert.strictEqual(p.distinctCards, coll.length);
    assert.strictEqual(p.catalogSize, 25);
    assert.strictEqual(p.boostersOpened, 3 + 1 + 2 + 1);
    assert.ok(p.rarestCardId && coll.some(c => c.cardId === p.rarestCardId));
    assert.ok(p.recentOpenings.length >= 1 && p.recentOpenings[0].cards.length === 5);
  });

  await t.test('chaque joueur a sa propre collection', async () => {
    const C = new Client();
    await C.post('/api/auth/register', { username: 'Chloé', password: 'motdepasse' });
    assert.strictEqual((await C.get('/api/collection')).data.owned.length, 0);
    assert.strictEqual((await C.get('/api/me')).data.boosters.available, 3);
  });

  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const cardBody = (extra = {}) => ({ name: 'Jean Dupont', rating: 77, position: 'eq', nation: 'FR', rarity: 'auto', active: true,
    stats: { VIT: 70, OAT: 71, CUIS: 72, CONT: 73, PC: 74, PLG: 75 }, image: { full: { data: PNG }, thumb: { data: PNG } }, ...extra });

  await t.test('admin : accès réservé', async () => {
    const C = new Client();
    await C.post('/api/auth/login', { username: 'Chloé', password: 'motdepasse' });
    assert.strictEqual((await C.get('/api/admin/cards')).status, 403);
    assert.strictEqual((await C.post('/api/admin/cards', cardBody())).status, 403);
    assert.strictEqual((await new Client().get('/api/admin/cards')).status, 401);
    const me = (await A.get('/api/me')).data.user;
    assert.strictEqual(me.isAdmin, true);
  });

  let newId;
  await t.test('admin : ajouter une carte (image stockée en base)', async () => {
    const r = await A.post('/api/admin/cards', cardBody());
    assert.strictEqual(r.status, 201, JSON.stringify(r.data));
    newId = r.data.id;
    assert.strictEqual(newId, 'jean-dupont');
    const r2 = await A.post('/api/admin/cards', cardBody());
    assert.strictEqual(r2.data.id, 'jean-dupont-2');
    const cards = (await new Client().get('/api/cards')).data.cards;
    const c = cards.find(x => x.id === newId);
    assert.strictEqual(c.rarity, 'bleu'); // 77 → Bleu automatiquement
    assert.strictEqual(c.position, 'EQ');
    const img = await fetch(BASE + c.imageUrl);
    assert.strictEqual(img.status, 200);
    assert.strictEqual(img.headers.get('content-type'), 'image/png');
    assert.strictEqual((await fetch(BASE + c.thumbUrl)).status, 200);
  });

  await t.test('admin : validations', async () => {
    assert.strictEqual((await A.post('/api/admin/cards', cardBody({ rating: 120 }))).status, 400);
    assert.strictEqual((await A.post('/api/admin/cards', cardBody({ image: undefined }))).status, 400);
    assert.strictEqual((await A.post('/api/admin/cards', cardBody({ image: { full: { data: 'aGVsbG8=' }, thumb: { data: PNG } } }))).status, 400);
    assert.strictEqual((await A.post('/api/admin/cards', cardBody({ stats: { VIT: 1 } }))).status, 400);
    assert.strictEqual((await A.post('/api/admin/cards', cardBody({ rarity: 'diamant' }))).status, 400);
  });

  await t.test('admin : carte fabriquée par le générateur (photo source + réglages)', async () => {
    const body = cardBody({ name: 'Généré Test', gen: { zoom: 1.4, x: .2, y: -.1, cutout: true }, source: { data: PNG } });
    assert.strictEqual((await A.post('/api/admin/cards', { ...body, source: undefined })).status, 400);
    const r = await A.post('/api/admin/cards', body);
    assert.strictEqual(r.status, 201, JSON.stringify(r.data));
    let c = (await A.get('/api/admin/cards')).data.cards.find(x => x.id === r.data.id);
    assert.deepStrictEqual({ ...c.gen, v: undefined }, { v: undefined, zoom: 1.4, x: .2, y: -.1, cutout: true });
    assert.strictEqual((await fetch(BASE + c.sourceUrl)).status, 200);
    // modification sans nouvelle photo : la photo source est conservée
    const r2 = await A.post('/api/admin/cards/' + r.data.id, { ...body, rating: 95, source: undefined });
    assert.strictEqual(r2.status, 200, JSON.stringify(r2.data));
    c = (await A.get('/api/admin/cards')).data.cards.find(x => x.id === r.data.id);
    assert.strictEqual(c.rarity, 'or_brillant');
    assert.strictEqual((await fetch(BASE + c.sourceUrl)).status, 200);
    // passage en « image déjà prête » : la photo source est supprimée
    await A.post('/api/admin/cards/' + r.data.id, { ...body, gen: undefined, source: undefined });
    c = (await A.get('/api/admin/cards')).data.cards.find(x => x.id === r.data.id);
    assert.strictEqual(c.gen, null);
    assert.strictEqual((await fetch(BASE + '/img/cards/' + r.data.id + '/source')).status, 404);
    await A.post('/api/admin/cards/' + r.data.id, { ...body, active: false, gen: undefined, source: undefined });
  });

  await t.test('admin : modifier, forcer la rareté, retirer une carte', async () => {
    const r = await A.post('/api/admin/cards/amine', { name: 'AMINE', rating: 81, position: 'EQ', nation: 'FR', rarity: 'violet', active: true,
      stats: { VIT: 83, OAT: 81, CUIS: 83, CONT: 84, PC: 57, PLG: 99 } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    let cards = (await new Client().get('/api/cards')).data.cards;
    assert.strictEqual(cards.find(c => c.id === 'amine').rarity, 'violet');
    assert.strictEqual(cards.find(c => c.id === 'amine').stats.PLG, 99);
    await A.post('/api/admin/cards/jean-dupont-2', { ...cardBody({ active: false }), image: undefined });
    cards = (await new Client().get('/api/cards')).data.cards;
    assert.strictEqual(cards.find(c => c.id === 'jean-dupont-2').active, false);
    assert.strictEqual((await A.post('/api/admin/cards/inconnue', cardBody())).status, 404);
  });

  await t.test('admin : probabilités réglables', async () => {
    const w = { bronze: 0, argent: 0, bleu: 0, violet: 0, rouge: 0, or: 0, or_brillant: 1, ultra_brillant: 0 };
    assert.strictEqual((await A.post('/api/admin/weights', { weights: w })).status, 200);
    const odds = (await new Client().get('/api/cards')).data.rarities;
    assert.strictEqual(odds.find(r => r.id === 'or_brillant').odds, 1);
    await db.query('UPDATE booster_stock SET available = 1 WHERE user_id = $1', [userA.id]);
    const open = await A.post('/api/boosters/open', { requestKey: key() });
    assert.ok(open.data.cards.every(c => ['thomas', 'lucas', 'malo'].includes(c.cardId)), JSON.stringify(open.data.cards));
    assert.strictEqual((await A.post('/api/admin/weights', { weights: { ...w, or_brillant: 0 } })).status, 400);
    assert.strictEqual((await A.post('/api/admin/weights', { weights: { ...w, or_brillant: -3 } })).status, 400);
    // remet les valeurs conseillées
    const def = (await A.get('/api/admin/cards')).data.defaultWeights;
    assert.strictEqual((await A.post('/api/admin/weights', { weights: def })).status, 200);
  });

  await t.test('300 cartes : le jeu reste rapide', async () => {
    const R = ['bronze', 'argent', 'bleu', 'violet', 'rouge', 'or', 'or_brillant', 'ultra_brillant'];
    await db.tx(async c => {
      for (let i = 0; i < 280; i++) {
        const id = 'test-' + i;
        await c.query(`INSERT INTO cards (id, name, rating, position, nation, rarity, stats, image, thumb, sort_order, active, image_version)
          VALUES ($1,$2,$3,'EQ','FR',$4,'{"VIT":50,"OAT":50,"CUIS":50,"CONT":50,"PC":50,"PLG":50}'::jsonb,'db','db',$5,TRUE,1)`,
          [id, 'Test ' + i, 40 + (i % 60), R[i % 8], 100 + i]);
        await c.query("INSERT INTO card_images (card_id, size, mime, data) VALUES ($1,'full','image/png',$2),($1,'thumb','image/png',$2)", [id, Buffer.from(PNG, 'base64')]);
      }
    });
    await stopServer(); await startServer(); // vide le cache
    const t0 = Date.now();
    const cards = (await new Client().get('/api/cards')).data;
    assert.ok(cards.cards.filter(c => c.active).length >= 300);
    assert.ok(cards.rarities.find(r => r.id === 'ultra_brillant').odds > 0);
    await db.query('UPDATE booster_stock SET available = 5 WHERE user_id = $1', [userA.id]);
    for (let i = 0; i < 5; i++) assert.strictEqual((await A.post('/api/boosters/open', { requestKey: key() })).status, 200);
    const thumbs = await Promise.all(cards.cards.slice(0, 120).map(c => fetch(BASE + c.thumbUrl).then(r => r.status)));
    assert.ok(thumbs.every(s => s === 200));
    assert.ok(Date.now() - t0 < 15000, 'trop lent : ' + (Date.now() - t0) + ' ms');
  });

  await t.test('les modifications Admin survivent au redémarrage (cards.json ne les écrase pas)', async () => {
    await stopServer(); await startServer();
    const cards = (await new Client().get('/api/cards')).data.cards;
    assert.strictEqual(cards.find(c => c.id === 'amine').rarity, 'violet');
    assert.ok(cards.find(c => c.id === 'jean-dupont'));
  });

  await t.test('amis : demande, acceptation, collection visible seulement entre amis', async () => {
    const B = new Client();
    await B.post('/api/auth/register', { username: 'Bob', password: 'bobbob1' });
    assert.strictEqual((await B.get('/api/friends/u/Alice')).status, 403);
    assert.strictEqual((await B.post('/api/friends/request', { username: 'inconnu' })).status, 404);
    assert.strictEqual((await B.post('/api/friends/request', { username: 'bob' })).status, 400);
    const r = await B.post('/api/friends/request', { username: 'alice' });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.data.status, 'pending');
    assert.strictEqual((await B.post('/api/friends/request', { username: 'Alice' })).status, 409);
    assert.strictEqual((await A.get('/api/me')).data.user.pendingFriends, 1);
    let la = (await A.get('/api/friends')).data;
    assert.strictEqual(la.incoming.length, 1);
    assert.strictEqual(la.incoming[0].username, 'Bob');
    // une tierce personne ne peut pas répondre à la place d'Alice
    const C = new Client(); await C.post('/api/auth/login', { username: 'Chloé', password: 'motdepasse' });
    assert.strictEqual((await C.post('/api/friends/respond', { requestId: la.incoming[0].requestId, accept: true })).status, 404);
    assert.strictEqual((await A.post('/api/friends/respond', { requestId: la.incoming[0].requestId, accept: true })).status, 200);
    la = (await A.get('/api/friends')).data;
    assert.strictEqual(la.friends.length, 1);
    assert.strictEqual(la.friends[0].username, 'Bob');
    assert.ok(la.me.distinct > 0);
    const fc = await B.get('/api/friends/u/Alice');
    assert.strictEqual(fc.status, 200);
    const mine = (await A.get('/api/collection')).data.owned;
    assert.strictEqual(fc.data.owned.length, mine.length);
    assert.strictEqual((await C.get('/api/friends/u/Alice')).status, 403);
    // demande croisée = acceptation automatique
    await C.post('/api/friends/request', { username: 'Bob' });
    const cross = await B.post('/api/friends/request', { username: 'Chloé' });
    assert.strictEqual(cross.data.status, 'accepted');
    assert.strictEqual((await B.get('/api/friends')).data.friends.length, 2);
    // refus et retrait
    await C.post('/api/friends/request', { username: 'Alice' });
    const inc = (await A.get('/api/friends')).data.incoming[0];
    await A.post('/api/friends/respond', { requestId: inc.requestId, accept: false });
    assert.strictEqual((await A.get('/api/friends')).data.incoming.length, 0);
    assert.strictEqual((await B.post('/api/friends/remove', { username: 'Alice' })).status, 200);
    assert.strictEqual((await B.get('/api/friends/u/Alice')).status, 403);
    assert.strictEqual((await new Client().get('/api/friends')).status, 401);
  });

  await t.test('photo de profil et marque admin', async () => {
    const PNG1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    assert.strictEqual((await A.post('/api/me/avatar', { image: { data: 'aGVsbG8=' } })).status, 400);
    const r = await A.post('/api/me/avatar', { image: { data: PNG1 } });
    assert.strictEqual(r.status, 200);
    assert.match(r.data.avatarUrl, /^\/img\/avatars\/\d+\?v=/);
    const img = await fetch(BASE + r.data.avatarUrl);
    assert.strictEqual(img.status, 200); assert.strictEqual(img.headers.get('content-type'), 'image/png');
    const me = (await A.get('/api/me')).data.user;
    assert.strictEqual(me.avatarUrl, r.data.avatarUrl);
    const prof = (await A.get('/api/profile')).data;
    assert.strictEqual(prof.isAdmin, true); assert.strictEqual(prof.avatarUrl, r.data.avatarUrl);
    const B = new Client(); await B.post('/api/auth/login', { username: 'Bob', password: 'bobbob1' });
    await B.post('/api/friends/request', { username: 'Alice' });
    const inc = (await A.get('/api/friends')).data.incoming[0];
    await A.post('/api/friends/respond', { requestId: inc.requestId, accept: true });
    const fb = (await B.get('/api/friends')).data;
    const alice = fb.friends.find(f => f.username === 'Alice');
    assert.strictEqual(alice.isAdmin, true); assert.strictEqual(alice.avatarUrl, r.data.avatarUrl);
    assert.strictEqual(fb.me.isAdmin, false); assert.strictEqual(fb.me.avatarUrl, null);
    const fc = (await B.get('/api/friends/u/Alice')).data;
    assert.strictEqual(fc.isAdmin, true);
    assert.strictEqual((await A.post('/api/me/avatar', { remove: true })).data.avatarUrl, null);
    assert.strictEqual((await fetch(BASE + r.data.avatarUrl)).status, 404);
    assert.strictEqual((await new Client().post('/api/me/avatar', { image: { data: PNG1 } })).status, 401);
  });

  await t.test('admins : nommés par le propriétaire uniquement', async () => {
    // ADMIN_USERS = 'Alice, autre' : Alice est propriétaire
    assert.strictEqual((await A.get('/api/me')).data.user.isOwner, true);
    const C = new Client(); await C.post('/api/auth/login', { username: 'Chloé', password: 'motdepasse' });
    assert.strictEqual((await C.get('/api/admin/cards')).status, 403);
    assert.strictEqual((await C.post('/api/admin/admins', { username: 'Chloé', admin: true })).status, 403);
    assert.strictEqual((await A.post('/api/admin/admins', { username: 'inconnu', admin: true })).status, 404);
    assert.strictEqual((await A.post('/api/admin/admins', { username: 'alice', admin: false })).status, 400);
    assert.strictEqual((await A.post('/api/admin/admins', { username: 'chloé', admin: true })).status, 200);
    const me = (await C.get('/api/me')).data.user;
    assert.strictEqual(me.isAdmin, true); assert.strictEqual(me.isOwner, false);
    assert.strictEqual((await C.get('/api/admin/cards')).status, 200);
    assert.strictEqual((await C.get('/api/admin/admins')).status, 403);
    assert.strictEqual((await C.post('/api/admin/admins', { username: 'Bob', admin: true })).status, 403);
    const list = (await A.get('/api/admin/admins')).data.admins.map(a => a.username + (a.owner ? '*' : '')).sort();
    assert.deepStrictEqual(list, ['Alice*', 'Chloé']);
    assert.strictEqual((await A.post('/api/admin/admins', { username: 'Chloé', admin: false })).status, 200);
    assert.strictEqual((await C.get('/api/admin/cards')).status, 403);
    assert.strictEqual((await C.get('/api/me')).data.user.isAdmin, false);
  });

  await t.test('admin : supprimer une carte (collections comprises, jamais recréée)', async () => {
    // Alice possède des cartes ; on supprime l'une d'elles
    const owned = (await A.get('/api/collection')).data.owned;
    const victim = owned.find(o => o.cardId !== 'thomas').cardId;
    const C = new Client(); await C.post('/api/auth/login', { username: 'Chloé', password: 'motdepasse' });
    assert.strictEqual((await C.post('/api/admin/cards/' + victim + '/delete', { confirm: victim })).status, 403);
    assert.strictEqual((await A.post('/api/admin/cards/' + victim + '/delete', {})).status, 400);
    const r = await A.post('/api/admin/cards/' + victim + '/delete', { confirm: victim });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.ok(r.data.playersAffected >= 1);
    assert.ok(!(await new Client().get('/api/cards')).data.cards.some(c => c.id === victim));
    assert.ok(!(await A.get('/api/collection')).data.owned.some(o => o.cardId === victim));
    assert.strictEqual((await A.get('/api/profile')).status, 200);
    assert.strictEqual((await A.post('/api/admin/cards/' + victim + '/delete', { confirm: victim })).status, 404);
    // après redémarrage, data/cards.json ne la recrée pas
    await stopServer(); await startServer();
    assert.ok(!(await new Client().get('/api/cards')).data.cards.some(c => c.id === victim));
    // et les boosters fonctionnent toujours
    await db.query('UPDATE booster_stock SET available = 1 WHERE user_id = $1', [userA.id]);
    assert.strictEqual((await A.post('/api/boosters/open', { requestKey: key() })).status, 200);
  });

  await t.test('persistance après redémarrage du serveur', async () => {
    const before = (await A.get('/api/collection')).data.owned;
    await stopServer();
    await startServer();
    const again = (await A.get('/api/collection')).data.owned; // même session (cookie)
    assert.deepStrictEqual(again.map(c => [c.cardId, c.quantity]).sort(), before.map(c => [c.cardId, c.quantity]).sort());
    const D = new Client();
    await D.post('/api/auth/login', { username: 'Alice', password: 'secret123' });
    assert.strictEqual((await D.get('/api/collection')).data.owned.length, before.length);
  });

  await t.test('déconnexion', async () => {
    assert.strictEqual((await A.post('/api/auth/logout', {})).status, 200);
    assert.strictEqual((await A.get('/api/me')).data.user, null);
  });

  await t.test('fichiers statiques et en-têtes de sécurité', async () => {
    const r = await fetch(BASE + '/');
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.strictEqual((await fetch(BASE + '/cards/thomas.webp')).status, 200);
    const trav = await fetch(BASE + '/%2e%2e/server.js');
    assert.notStrictEqual(trav.status, 200);
  });

  await stopServer();
  await db.end();
});
