'use strict';
/**
 * Client PostgreSQL minimal, sans dépendance (protocole v3).
 * - TLS (avec SNI, compatible Neon), authentification SCRAM-SHA-256 / MD5 / mot de passe.
 * - Requêtes paramétrées ($1, $2...) via le protocole étendu : aucune injection SQL possible.
 * - Pool de connexions + transactions.
 */
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

function parseUrl(url) {
  const u = new URL(url);
  const sslmode = u.searchParams.get('sslmode') || (['localhost', '127.0.0.1', '::1'].includes(u.hostname) ? 'disable' : 'require');
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')) || decodeURIComponent(u.username),
    sslmode,
  };
}

class PgError extends Error {
  constructor(fields) {
    super(fields.M || 'Erreur PostgreSQL');
    this.code = fields.C;
    this.detail = fields.D;
    this.constraint = fields.n;
    this.severity = fields.S;
  }
}

const TYPE_PARSERS = {
  16: v => v === 't',
  20: v => Number(v), 21: v => Number(v), 23: v => Number(v), 26: v => Number(v),
  700: v => Number(v), 701: v => Number(v), 1700: v => Number(v),
  1114: v => new Date(v.replace(' ', 'T') + 'Z'),
  1184: v => new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')),
  114: v => JSON.parse(v), 3802: v => JSON.parse(v),
  17: v => Buffer.from(v.slice(2), 'hex'),
};

function serialize(v) {
  if (v === null || v === undefined) return null;
  if (Buffer.isBuffer(v)) return '\\x' + v.toString('hex');
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function cstr(s) { return Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]); }
function int32(n) { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; }
function int16(n) { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; }
function msg(type, body) {
  const head = Buffer.alloc(5);
  head.write(type, 0, 'ascii');
  head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
}

class Connection {
  constructor(cfg) {
    this.cfg = cfg;
    this.buf = Buffer.alloc(0);
    this.queue = [];      // requêtes en attente d'exécution
    this.current = null;  // requête en cours
    this.dead = false;
    this.ready = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const { host, port, sslmode } = this.cfg;
      const raw = net.connect({ host, port });
      raw.setKeepAlive(true, 30000);
      raw.setNoDelay(true);
      this._onReady = resolve;
      this._onFail = reject;
      const fail = err => { this._die(err); };
      raw.once('error', fail);
      raw.once('connect', () => {
        if (sslmode === 'disable') return this._attach(raw);
        raw.write(Buffer.concat([int32(8), int32(80877103)]));
        raw.once('data', d => {
          if (d[0] !== 0x53) return fail(new Error('Le serveur PostgreSQL refuse le TLS'));
          const sock = tls.connect({
            socket: raw,
            servername: net.isIP(host) ? undefined : host,
            rejectUnauthorized: sslmode !== 'no-verify',
          });
          sock.once('secureConnect', () => this._attach(sock));
          sock.once('error', fail);
        });
      });
      this.timer = setTimeout(() => fail(new Error('Délai de connexion PostgreSQL dépassé')), 15000);
    });
  }

  _attach(sock) {
    this.sock = sock;
    sock.on('data', d => this._data(d));
    sock.on('error', e => this._die(e));
    sock.on('close', () => this._die(new Error('Connexion PostgreSQL fermée')));
    const { user, database } = this.cfg;
    const params = Buffer.concat([
      cstr('user'), cstr(user), cstr('database'), cstr(database),
      cstr('client_encoding'), cstr('UTF8'), cstr('application_name'), cstr('chaubet-ultimate'),
      cstr('TimeZone'), cstr('UTC'), cstr('DateStyle'), cstr('ISO, YMD'),
      Buffer.from([0]),
    ]);
    const body = Buffer.concat([int32(196608), params]);
    sock.write(Buffer.concat([int32(body.length + 4), body]));
  }

  _die(err) {
    if (this.dead) return;
    this.dead = true;
    clearTimeout(this.timer);
    if (!this.ready && this._onFail) this._onFail(err);
    const pending = [this.current, ...this.queue].filter(Boolean);
    this.current = null; this.queue = [];
    for (const q of pending) q.reject(Object.assign(err, { connectionLost: true }));
    try { this.sock && this.sock.destroy(); } catch (_) { /* rien */ }
    if (this.onDead) this.onDead();
  }

  _data(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.buf.length >= 5) {
      const len = this.buf.readInt32BE(1);
      if (this.buf.length < len + 1) break;
      const type = String.fromCharCode(this.buf[0]);
      const body = this.buf.subarray(5, len + 1);
      this.buf = this.buf.subarray(len + 1);
      try { this._message(type, body); } catch (e) { this._die(e); return; }
    }
  }

  _readFields(body) {
    const f = {}; let i = 0;
    while (i < body.length && body[i] !== 0) {
      const code = String.fromCharCode(body[i]); i++;
      const end = body.indexOf(0, i);
      f[code] = body.toString('utf8', i, end); i = end + 1;
    }
    return f;
  }

  _message(type, body) {
    switch (type) {
      case 'R': return this._auth(body);
      case 'S': case 'K': case 'N': case 'A': return;
      case 'E': {
        const err = new PgError(this._readFields(body));
        if (!this.ready) return this._die(err);
        if (this.current) this.current.error = err;
        return;
      }
      case 'Z':
        if (!this.ready) {
          this.ready = true; clearTimeout(this.timer);
          this._onReady(this);
        } else if (this.current) {
          const q = this.current; this.current = null;
          if (q.error) q.reject(q.error); else q.resolve({ rows: q.rows, rowCount: q.rowCount, command: q.command });
        }
        return this._next();
      case '1': case '2': case 'n': case 's': case 'I': return;
      case 'T': {
        const n = body.readInt16BE(0); let i = 2; const fields = [];
        for (let k = 0; k < n; k++) {
          const end = body.indexOf(0, i);
          const name = body.toString('utf8', i, end); i = end + 1;
          const typeOid = body.readInt32BE(i + 6);
          i += 18;
          fields.push({ name, parse: TYPE_PARSERS[typeOid] || (v => v) });
        }
        if (this.current) this.current.fields = fields;
        return;
      }
      case 'D': {
        const q = this.current; if (!q) return;
        const n = body.readInt16BE(0); let i = 2; const row = {};
        for (let k = 0; k < n; k++) {
          const len = body.readInt32BE(i); i += 4;
          const f = q.fields[k];
          if (len === -1) row[f.name] = null;
          else { row[f.name] = f.parse(body.toString('utf8', i, i + len)); i += len; }
        }
        q.rows.push(row);
        return;
      }
      case 'C': {
        const tag = body.toString('utf8', 0, body.length - 1);
        if (this.current) {
          this.current.command = tag.split(' ')[0];
          const last = Number(tag.split(' ').pop());
          this.current.rowCount = Number.isFinite(last) ? last : 0;
        }
        return;
      }
      default: return;
    }
  }

  _auth(body) {
    const code = body.readInt32BE(0);
    const { user, password } = this.cfg;
    if (code === 0) return;
    if (code === 3) return this.sock.write(msg('p', cstr(password)));
    if (code === 5) {
      const salt = body.subarray(4, 8);
      const inner = crypto.createHash('md5').update(password + user).digest('hex');
      const outer = crypto.createHash('md5').update(Buffer.concat([Buffer.from(inner), salt])).digest('hex');
      return this.sock.write(msg('p', cstr('md5' + outer)));
    }
    if (code === 10) {
      const mechs = body.toString('utf8', 4).split('\0').filter(Boolean);
      if (!mechs.includes('SCRAM-SHA-256')) throw new Error('Méthode SASL non supportée : ' + mechs.join(','));
      this.nonce = crypto.randomBytes(18).toString('base64');
      this.clientFirstBare = 'n=*,r=' + this.nonce;
      const data = Buffer.from('n,,' + this.clientFirstBare);
      return this.sock.write(msg('p', Buffer.concat([cstr('SCRAM-SHA-256'), int32(data.length), data])));
    }
    if (code === 11) {
      const serverFirst = body.toString('utf8', 4);
      const attrs = Object.fromEntries(serverFirst.split(',').map(p => [p[0], p.slice(2)]));
      if (!attrs.r || !attrs.r.startsWith(this.nonce)) throw new Error('Nonce SCRAM invalide');
      const salted = crypto.pbkdf2Sync(password.normalize('NFKC'), Buffer.from(attrs.s, 'base64'), Number(attrs.i), 32, 'sha256');
      const clientKey = crypto.createHmac('sha256', salted).update('Client Key').digest();
      const storedKey = crypto.createHash('sha256').update(clientKey).digest();
      const finalNoProof = 'c=biws,r=' + attrs.r;
      const authMessage = this.clientFirstBare + ',' + serverFirst + ',' + finalNoProof;
      const sig = crypto.createHmac('sha256', storedKey).update(authMessage).digest();
      const proof = Buffer.from(clientKey.map((b, i) => b ^ sig[i])).toString('base64');
      const serverKey = crypto.createHmac('sha256', salted).update('Server Key').digest();
      this.expectedServerSig = crypto.createHmac('sha256', serverKey).update(authMessage).digest('base64');
      return this.sock.write(msg('p', Buffer.from(finalNoProof + ',p=' + proof)));
    }
    if (code === 12) {
      const v = body.toString('utf8', 4).split(',').find(p => p.startsWith('v='));
      if (!v || v.slice(2) !== this.expectedServerSig) throw new Error('Signature serveur SCRAM invalide');
      return;
    }
    throw new Error('Méthode d\'authentification PostgreSQL non supportée : ' + code);
  }

  query(text, params = []) {
    if (this.dead) return Promise.reject(Object.assign(new Error('Connexion fermée'), { connectionLost: true }));
    return new Promise((resolve, reject) => {
      this.queue.push({ text, params, resolve, reject, rows: [], fields: [], rowCount: 0 });
      this._next();
    });
  }

  /** Protocole simple : permet plusieurs instructions SQL d'un coup (sans paramètres). */
  exec(text) {
    if (this.dead) return Promise.reject(Object.assign(new Error('Connexion fermée'), { connectionLost: true }));
    return new Promise((resolve, reject) => {
      this.queue.push({ text, params: [], simple: true, resolve, reject, rows: [], fields: [], rowCount: 0 });
      this._next();
    });
  }

  _next() {
    if (this.current || !this.ready || this.dead || !this.queue.length) return;
    const q = this.current = this.queue.shift();
    if (q.simple) return this.sock.write(msg('Q', cstr(q.text)));
    const vals = q.params.map(serialize);
    const bindParts = [cstr(''), cstr(''), int16(0), int16(vals.length)];
    for (const v of vals) {
      if (v === null) bindParts.push(int32(-1));
      else { const b = Buffer.from(v, 'utf8'); bindParts.push(int32(b.length), b); }
    }
    bindParts.push(int16(0));
    this.sock.write(Buffer.concat([
      msg('P', Buffer.concat([cstr(''), cstr(q.text), int16(0)])),
      msg('B', Buffer.concat(bindParts)),
      msg('D', Buffer.concat([Buffer.from('P'), cstr('')])),
      msg('E', Buffer.concat([cstr(''), int32(0)])),
      msg('S', Buffer.alloc(0)),
    ]));
  }

  end() {
    if (this.dead) return;
    try { this.sock.write(msg('X', Buffer.alloc(0))); } catch (_) { /* rien */ }
    this._die(new Error('Connexion fermée volontairement'));
  }
}

class Pool {
  constructor(url, { max = 5 } = {}) {
    this.cfg = parseUrl(url);
    this.max = max;
    this.idle = [];
    this.total = 0;
    this.waiters = [];
  }

  async _create() {
    this.total++;
    const c = new Connection(this.cfg);
    c.onDead = () => {
      this.total--;
      this.idle = this.idle.filter(x => x !== c);
      this._wake();
    };
    try { return await c.connect(); } catch (e) { throw e; }
  }

  _wake() {
    if (this.waiters.length && (this.idle.length || this.total < this.max)) {
      const w = this.waiters.shift();
      this.acquire().then(w.resolve, w.reject);
    }
  }

  async acquire() {
    while (this.idle.length) {
      const c = this.idle.pop();
      if (!c.dead) return c;
    }
    if (this.total < this.max) return this._create();
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }

  release(c) {
    if (c.dead) return this._wake();
    if (this.waiters.length) return this.waiters.shift().resolve(c);
    this.idle.push(c);
  }

  async query(text, params) {
    for (let attempt = 0; ; attempt++) {
      const c = await this.acquire();
      try {
        const r = await c.query(text, params);
        this.release(c);
        return r;
      } catch (e) {
        this.release(c);
        if (e.connectionLost && attempt === 0) continue; // la base s'était endormie : on réessaie une fois
        throw e;
      }
    }
  }

  async exec(text) {
    const c = await this.acquire();
    try { return await c.exec(text); } finally { this.release(c); }
  }

  /** Exécute fn(client) dans une transaction. Annule tout en cas d'erreur. */
  async tx(fn) {
    for (let attempt = 0; ; attempt++) {
      const c = await this.acquire();
      let began = false;
      try {
        await c.query('BEGIN');
        began = true;
        const result = await fn({ query: (t, p) => c.query(t, p) });
        await c.query('COMMIT');
        this.release(c);
        return result;
      } catch (e) {
        if (!c.dead) { try { await c.query('ROLLBACK'); } catch (_) { /* rien */ } }
        this.release(c);
        if (e.connectionLost && !began && attempt === 0) continue;
        throw e;
      }
    }
  }

  async end() {
    for (const c of this.idle) c.end();
    this.idle = [];
  }
}

module.exports = { Pool, PgError, parseUrl };
