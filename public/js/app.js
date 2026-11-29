/* CHAUBET ULTIMATE — application (navigateur). Aucune décision de jeu n'est prise ici : tout est tiré côté serveur. */
'use strict';
(() => {
  // =====================================================================
  // Utilitaires
  // =====================================================================
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase().trim();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = () => matchMedia('(max-width: 820px)').matches;

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  }

  async function api(path, body) {
    const opts = { credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opts.method = 'POST';
      opts.headers['Content-Type'] = 'application/json';
      opts.headers['X-Requested-With'] = 'chaubet';
      opts.body = JSON.stringify(body);
    }
    let res;
    try { res = await fetch(path, opts); }
    catch (_) { throw Object.assign(new Error('Connexion impossible. Vérifie ton réseau.'), { status: 0 }); }
    let data = {};
    try { data = await res.json(); } catch (_) { /* rien */ }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Une erreur est survenue.'), { status: res.status });
    return data;
  }

  function toast(msg, type = '') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    $('#toast-root').appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 400); }, 3600);
  }

  function fmtDuration(ms) {
    if (ms == null) return '';
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ':' : '') + String(m).padStart(h ? 2 : 1, '0') + ':' + String(sec).padStart(2, '0');
  }
  const fmtDate = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtDateShort = d => {
    const x = new Date(d);
    return x.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + '<br>' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };

  // =====================================================================
  // Icônes, drapeaux, visuels
  // =====================================================================
  const I = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    pack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12l1 3-1 3v9l1 3H5l1-3V9L5 6z"/><path d="M8.5 13.5 10 15l2-4 2 4 1.5-1.5L15 17H9z"/></svg>',
    coll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="11" height="16" rx="2"/><path d="M17 4.5 20.5 6a1 1 0 0 1 .5 1.3L16 19"/><path d="M7 2.5h8"/></svg>',
    cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="9" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    friends: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.9-3.6 3.4-5.5 6.5-5.5s5.6 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 14.6c2.6.2 4.4 1.9 5 5.4"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    clock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  };

  const FLAGS = {
    FR: { name: 'France', svg: '<svg viewBox="0 0 3 2"><rect width="1" height="2" fill="#0055A4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#EF4135"/></svg>' },
    DZ: { name: 'Algérie', svg: '<svg viewBox="0 0 60 40"><rect width="30" height="40" fill="#006233"/><rect x="30" width="30" height="40" fill="#fff"/><circle cx="30" cy="20" r="10" fill="#D21034"/><circle cx="32.5" cy="20" r="8" fill="#fff"/><path d="m34.2 15.6 1.6 3.4 3.7.4-2.8 2.5.8 3.7-3.3-1.9-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z" transform="rotate(-18 35 20)" fill="#D21034"/></svg>' },
    CN: { name: 'Chine', svg: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#DE2910"/><path d="m5 2 1.18 3.62H10l-3.09 2.24 1.18 3.62L5 9.24l-3.09 2.24 1.18-3.62L0 5.62h3.82z" fill="#FFDE00"/><g fill="#FFDE00"><circle cx="10" cy="2" r=".9"/><circle cx="12" cy="4" r=".9"/><circle cx="12" cy="7" r=".9"/><circle cx="10" cy="9" r=".9"/></g></svg>' },
  };
  const tri = (a, b, c, vertical = true) => vertical
    ? `<svg viewBox="0 0 3 2"><rect width="1" height="2" fill="${a}"/><rect x="1" width="1" height="2" fill="${b}"/><rect x="2" width="1" height="2" fill="${c}"/></svg>`
    : `<svg viewBox="0 0 3 2"><rect width="3" height=".67" fill="${a}"/><rect y=".67" width="3" height=".67" fill="${b}"/><rect y="1.33" width="3" height=".67" fill="${c}"/></svg>`;
  const star = (cx, cy, r, fill) => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .4 : r; d += (i ? 'L' : 'M') + (cx + Math.cos(a) * rr).toFixed(3) + ' ' + (cy + Math.sin(a) * rr).toFixed(3); } return `<path d="${d}Z" fill="${fill}"/>`; };
  Object.assign(FLAGS, {
    BE: { name: 'Belgique', svg: tri('#000', '#FDDA24', '#EF3340') },
    IT: { name: 'Italie', svg: tri('#009246', '#fff', '#CE2B37') },
    DE: { name: 'Allemagne', svg: tri('#000', '#DD0000', '#FFCE00', false) },
    NL: { name: 'Pays-Bas', svg: tri('#AE1C28', '#fff', '#21468B', false) },
    RO: { name: 'Roumanie', svg: tri('#002B7F', '#FCD116', '#CE1126') },
    IE: { name: 'Irlande', svg: tri('#169B62', '#fff', '#FF883E') },
    CI: { name: 'Côte d\'Ivoire', svg: tri('#F77F00', '#fff', '#009E60') },
    ML: { name: 'Mali', svg: tri('#14B53A', '#FCD116', '#CE1126') },
    GN: { name: 'Guinée', svg: tri('#CE1126', '#FCD116', '#009460') },
    SN: { name: 'Sénégal', svg: tri('#00853F', '#FDEF42', '#E31B23').replace('</svg>', star(1.5, 1, .3, '#00853F') + '</svg>') },
    CM: { name: 'Cameroun', svg: tri('#007A5E', '#CE1126', '#FCD116').replace('</svg>', star(1.5, 1, .3, '#FCD116') + '</svg>') },
    ES: { name: 'Espagne', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#AA151B"/><rect y=".5" width="3" height="1" fill="#F1BF00"/></svg>' },
    PT: { name: 'Portugal', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#DA291C"/><rect width="1.2" height="2" fill="#046A38"/><circle cx="1.2" cy="1" r=".35" fill="#FFE900"/></svg>' },
    PL: { name: 'Pologne', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#DC143C"/><rect width="3" height="1" fill="#fff"/></svg>' },
    MA: { name: 'Maroc', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#C1272D"/>' + star(1.5, 1.02, .42, 'none').replace('fill="none"', 'fill="none" stroke="#006233" stroke-width=".07"') + '</svg>' },
    TN: { name: 'Tunisie', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#E70013"/><circle cx="1.5" cy="1" r=".5" fill="#fff"/><circle cx="1.5" cy="1" r=".37" fill="#E70013"/><circle cx="1.6" cy="1" r=".3" fill="#fff"/>' + star(1.58, 1, .18, '#E70013') + '</svg>' },
    TR: { name: 'Turquie', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#E30A17"/><circle cx="1.1" cy="1" r=".5" fill="#fff"/><circle cx="1.23" cy="1" r=".4" fill="#E30A17"/>' + star(1.82, 1, .22, '#fff') + '</svg>' },
    PS: { name: 'Palestine', svg: '<svg viewBox="0 0 3 2"><rect width="3" height=".67" fill="#000"/><rect y=".67" width="3" height=".67" fill="#fff"/><rect y="1.33" width="3" height=".67" fill="#149954"/><path d="M0 0 1.1 1 0 2Z" fill="#E4312B"/></svg>' },
    CD: { name: 'RD Congo', svg: '<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#007FFF"/><path d="M0 2 3 0V.35L.5 2Z" fill="#F7D618"/><path d="M0 1.75 2.6 0H3L0 2Z" fill="#CE1021"/>' + star(.45, .45, .3, '#F7D618') + '</svg>' },
  });
  const flag = (code, cls = 'flag') => {
    const f = FLAGS[code];
    if (!f) return '';
    return f.svg.replace('<svg ', `<svg class="${cls}" role="img" aria-label="${f.name}" preserveAspectRatio="none" `);
  };

  const CROWN_PATH = '<path d="M3 12 17 25 32 2 47 25 61 12 55 38H9Z"/><rect x="9" y="41" width="46" height="7" rx="2"/>';
  const CARD_SHAPE = 'M16 30Q16 22 24 21L74 13Q88 11 94 5L100 1L106 5Q112 11 126 13L176 21Q184 22 184 30L184 248Q184 260 174 266L108 295Q100 299 92 295L26 266Q16 260 16 248Z';

  let svgSeq = 0;
  function cardBackSvg() {
    const k = 'cb' + (++svgSeq);
    return `<svg viewBox="0 0 200 300" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="${k}G" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset=".45" stop-color="#f4c34d"/><stop offset="1" stop-color="#9a6512"/></linearGradient>
        <radialGradient id="${k}B" cx=".5" cy=".42" r=".7"><stop offset="0" stop-color="#2a1f33"/><stop offset="1" stop-color="#07060b"/></radialGradient>
      </defs>
      <rect width="200" height="300" fill="#050408"/>
      <path d="${CARD_SHAPE}" fill="url(#${k}B)" stroke="url(#${k}G)" stroke-width="3"/>
      <g stroke="rgba(244,195,77,.22)" stroke-width="1" fill="none">
        <path d="M30 40 100 150 170 40M30 250 100 150 170 250M16 150H184M60 22 100 150 140 22M50 270 100 150 150 270"/>
      </g>
      <circle cx="100" cy="140" r="46" fill="rgba(0,0,0,.55)" stroke="url(#${k}G)" stroke-width="2"/>
      <g transform="translate(72 112) scale(.875)" fill="url(#${k}G)">${CROWN_PATH}</g>
      <text x="100" y="214" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="26" fill="url(#${k}G)" letter-spacing="1">CHAUBET</text>
      <text x="100" y="232" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="8.5" fill="#b7aec4" letter-spacing="5">ULTIMATE</text>
    </svg>`;
  }

  function packSvg(cls = 'pack-svg') {
    const k = 'pk' + (++svgSeq);
    return `<svg class="${cls}" viewBox="0 0 200 320" aria-hidden="true">
      <defs>
        <linearGradient id="${k}F" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff4c9"/><stop offset=".22" stop-color="#f2be45"/><stop offset=".45" stop-color="#a26b10"/>
          <stop offset=".62" stop-color="#ffe08a"/><stop offset=".8" stop-color="#c28a1f"/><stop offset="1" stop-color="#6e4708"/>
        </linearGradient>
        <linearGradient id="${k}D" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16111d"/><stop offset="1" stop-color="#050407"/></linearGradient>
        <linearGradient id="${k}S" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="rgba(255,255,255,0)"/><stop offset=".5" stop-color="rgba(255,255,255,.65)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient>
      </defs>
      <g class="tear-bottom">
        <rect x="0" y="40" width="200" height="272" fill="url(#${k}F)"/>
        <path d="M0 306 ${Array.from({ length: 21 }, (_, i) => `L${i * 10} ${306 + (i % 2 ? 7 : 0)}`).join(' ')} L200 300 L0 300Z" fill="#8a5a0c"/>
        <rect x="14" y="62" width="172" height="216" rx="10" fill="url(#${k}D)" stroke="rgba(255,241,184,.65)" stroke-width="1.5"/>
        <g stroke="rgba(244,195,77,.25)" fill="none"><path d="M14 90 100 170 186 90M14 250 100 170 186 250"/></g>
        <circle cx="100" cy="138" r="38" fill="rgba(0,0,0,.5)" stroke="url(#${k}F)" stroke-width="2"/>
        <g transform="translate(76 114) scale(.75)" fill="url(#${k}F)">${CROWN_PATH}</g>
        <text x="100" y="210" text-anchor="middle" font-family="Anton, Impact, sans-serif" font-size="31" fill="url(#${k}F)" letter-spacing="1">CHAUBET</text>
        <text x="100" y="228" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="9" fill="#e8dcc0" letter-spacing="5.5">ULTIMATE</text>
        <rect x="56" y="244" width="88" height="20" rx="10" fill="rgba(244,195,77,.16)" stroke="rgba(244,195,77,.5)"/>
        <text x="100" y="258" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="8.5" fill="#ffe9a8" letter-spacing="2">5 CARTES</text>
        <rect x="-60" y="40" width="40" height="272" fill="url(#${k}S)" opacity=".55" transform="skewX(-18)">
          <animate attributeName="x" values="-80;260;260" dur="3.2s" repeatCount="indefinite"/>
        </rect>
      </g>
      <g class="tear-top">
        <path d="M0 14 ${Array.from({ length: 21 }, (_, i) => `L${i * 10} ${14 - (i % 2 ? 7 : 0)}`).join(' ')} L200 40 L0 40Z" fill="url(#${k}F)"/>
        <path d="M0 40 H200" stroke="rgba(0,0,0,.35)" stroke-dasharray="4 3"/>
        <text x="100" y="31" text-anchor="middle" font-family="Inter, sans-serif" font-weight="800" font-size="7" fill="rgba(60,38,4,.8)" letter-spacing="3">BOOSTER OFFICIEL</text>
      </g>
    </svg>`;
  }

  // =====================================================================
  // État
  // =====================================================================
  const S = {
    cards: [], cardMap: {}, rarities: [], rarityMap: {}, rules: {},
    user: null, boosters: null, nextAt: null,
    collection: null, // Map cardId -> quantity
    catalogFilter: { q: '', rarities: new Set(), position: '', min: 40, max: 99, sort: 'rating-desc' },
    collFilter: { view: 'all', rarity: '' },
    opening: false,
  };
  const rank = c => (S.rarityMap[c.rarity] || {}).rank || 0;
  const rLabel = id => (S.rarityMap[id] || {}).label || id;
  const STAT_KEYS = ['VIT', 'OAT', 'CUIS', 'CONT', 'PC', 'PLG'];
  const img = (c, size) => size === 'thumb' ? c.thumbUrl : c.imageUrl;

  async function loadCatalogue() {
    const d = await api('/api/cards');
    S.cards = d.cards.filter(c => c.active);
    S.cardMap = Object.fromEntries(d.cards.map(c => [c.id, c])); // inclut les cartes retirées (collections)
    S.rarities = d.rarities;
    S.rarityMap = Object.fromEntries(d.rarities.map(r => [r.id, r]));
    S.rules = d.rules;
  }

  async function loadMe() {
    const d = await api('/api/me');
    S.user = d.user;
    setBoosters(d.boosters || null);
  }

  function setBoosters(b) {
    S.boosters = b;
    S.nextAt = b && b.nextInMs != null ? Date.now() + b.nextInMs : null;
    renderChrome();
    tick();
  }

  async function loadCollection() {
    const d = await api('/api/collection');
    S.collection = new Map(d.owned.map(o => [o.cardId, o.quantity]));
  }

  // =====================================================================
  // Habillage : navigation, compteur
  // =====================================================================
  const ROUTES = [
    { path: '/', label: 'Accueil', icon: 'home' },
    { path: '/booster', label: 'Ouvrir un booster', short: 'Booster', icon: 'pack', center: true },
    { path: '/collection', label: 'Ma collection', short: 'Collection', icon: 'coll' },
    { path: '/catalogue', label: 'Cartes', short: 'Cartes', icon: 'cards' },
    { path: '/amis', label: 'Amis', short: 'Amis', icon: 'friends' },
    { path: '/profil', label: 'Mon profil', short: 'Profil', icon: 'user', desktopOnly: true },
  ];

  function currentPath() { return (location.hash.replace(/^#/, '').split('?')[0]) || '/'; }

  function renderChrome() {
    const path = currentPath();
    const section = '/' + (path.split('/')[1] || '');
    const pending = S.user ? (S.user.pendingFriends || 0) : 0;
    const badge = r => r.path === '/amis' && pending ? `<span class="nav-badge">${pending}</span>` : '';
    $('#nav-desktop').innerHTML = ROUTES.map(r =>
      `<a class="nav-link ${r.path === section ? 'active' : ''}" href="#${r.path}">${r.label}${badge(r)}</a>`).join('')
      + (S.user && S.user.isAdmin ? `<a class="nav-link nav-admin ${path === '/admin' ? 'active' : ''}" href="#/admin">Admin</a>` : '');
    const n = S.boosters ? S.boosters.available : 0;
    $('#tabbar').innerHTML = ROUTES.filter(r => !r.desktopOnly).map(r => r.center
      ? `<a class="tab tab-center ${r.path === section ? 'active' : ''}" href="#${r.path}" aria-label="${r.label}"><span class="tab-orb">${I[r.icon]}</span>${S.user && n ? `<span class="tab-badge">${n}</span>` : ''}<span class="lbl">${r.short}</span></a>`
      : `<a class="tab ${r.path === section ? 'active' : ''}" href="#${r.path}">${I[r.icon]}${r.path === '/amis' && pending ? `<span class="tab-dot">${pending}</span>` : ''}<span>${r.short || r.label}</span></a>`).join('');
    const right = $('#topbar-right');
    if (S.user) {
      right.innerHTML = `
        <a class="pack-pill" href="#/booster" title="Boosters disponibles">
          ${miniPack()}<span class="pp-count">${n}<span class="muted" style="font-size:13px">/${S.boosters ? S.boosters.max : 5}</span></span>
          <span class="pp-timer" data-timer="short"></span>
        </a>
        <a class="user-chip ${path === '/profil' ? 'active' : ''} ${S.user.isAdmin ? 'admin' : ''}" href="#/profil" title="Mon profil"><span class="avatar">${S.user.avatarUrl ? `<img src="${esc(S.user.avatarUrl)}" alt="">` : esc(S.user.username[0].toUpperCase())}</span><span>${esc(S.user.username)}</span></a>`;
    } else {
      right.innerHTML = `<a class="btn btn-ghost btn-sm" href="#/connexion">Connexion</a>`;
    }
  }

  function miniPack() {
    const k = 'mp' + (++svgSeq);
    return `<svg class="pp-icon" viewBox="0 0 22 28"><defs><linearGradient id="${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset=".5" stop-color="#f4c34d"/><stop offset="1" stop-color="#8a5a0c"/></linearGradient></defs><path d="M1 3l2-2 2 2 2-2 2 2 2-2 2 2 2-2 2 2 2-2 2 2v22l-2 2-2-2-2 2-2-2-2 2-2-2-2 2-2-2-2 2-2-2z" fill="url(#${k})"/><g transform="translate(5.5 10) scale(.17)" fill="#2a1a04">${CROWN_PATH}</g></svg>`;
  }

  let refreshing = false;
  function tick() {
    let ms = S.nextAt ? S.nextAt - Date.now() : null;
    if (ms != null && ms <= 0 && !refreshing && S.user) {
      refreshing = true;
      loadMe().catch(() => {}).finally(() => { refreshing = false; if (!S.opening) softRefresh(); });
      ms = 0;
    }
    const full = S.boosters && S.boosters.available >= S.boosters.max;
    for (const el of $$('[data-timer]')) {
      if (!S.user) { el.textContent = ''; continue; }
      if (full) el.textContent = el.dataset.timer === 'short' ? 'MAX' : 'Stock plein (5/5)';
      else el.textContent = fmtDuration(ms);
    }
  }
  setInterval(tick, 1000);

  // Rafraîchit la vue courante sans animation lourde (après une régénération).
  function softRefresh() {
    const p = currentPath();
    if (p === '/' || p === '/booster') route();
  }

  // =====================================================================
  // Composants
  // =====================================================================
  function tile(c, { i = 0, qty = 0, missing = false, extra = '' } = {}) {
    return `<button class="tile r-${c.rarity} ${missing ? 'missing' : ''}" style="--i:${Math.min(i, 24)}" data-card="${c.id}" aria-label="${esc(c.name)}, note ${c.rating}">
      <div class="tile-card">
        <img src="${img(c, 'thumb')}" alt="" loading="lazy" decoding="async" width="360" height="540">
        ${missing ? `<div class="lock"><span>${I.lock}</span></div>` : ''}
        ${qty > 1 ? `<span class="qty-badge">×${qty}</span>` : ''}
        ${extra}
      </div>
      <div class="tile-meta">
        <span class="tile-name"><i class="rdot"></i>${esc(c.name)}</span>
        <span class="tile-sub">${c.rating} · ${esc(c.position)}</span>
      </div>
    </button>`;
  }

  function statClass(v) { return v >= 85 ? 'sv-elite' : v >= 70 ? 'sv-good' : v >= 50 ? 'sv-mid' : 'sv-low'; }

  function rpill(id) { return `<span class="rpill r-${id}"><i class="rdot"></i>${esc(rLabel(id))}</span>`; }

  function bindTiles(root) {
    root.addEventListener('click', e => {
      const t = e.target.closest('[data-card]');
      if (t && root.contains(t)) openCardModal(t.dataset.card);
    });
  }

  // ---------- Modale d'une carte ----------
  function openCardModal(id) {
    const c = S.cardMap[id];
    if (!c) return;
    const qty = S.collection ? (S.collection.get(id) || 0) : null;
    const root = $('#modal-root');
    root.innerHTML = `
      <div class="modal r-${c.rarity}" role="dialog" aria-modal="true" aria-label="${esc(c.name)}">
        <button class="modal-close" aria-label="Fermer">${I.close}</button>
        <div class="modal-body">
          <div class="tilt"><div class="tilt-card"><img src="${img(c)}" alt="Carte ${esc(c.name)}"><div class="foil"></div><div class="glare"></div></div></div>
          <div class="card-info">
            ${rpill(c.rarity)}
            <h2 class="rname">${esc(c.name)}</h2>
            <div class="info-line">
              <span class="big-rating">${c.rating}<small>NOTE</small></span>
              <span class="tag">${esc(c.position)}</span>
              ${c.nation ? `<span class="tag">${flag(c.nation)}${esc((FLAGS[c.nation] || {}).name || c.nation)}</span>` : ''}
            </div>
            <div class="stats">
              ${STAT_KEYS.map(k => { const v = c.stats[k]; return `<div class="stat-bar"><span>${k}</span><b class="${statClass(v)}">${v}</b><div><i style="width:${v}%"></i></div></div>`; }).join('')}
            </div>
            ${S.user && qty != null ? `<div class="own-line ${qty ? 'yes' : ''}">${qty ? `✓ Dans ta collection · ${qty} exemplaire${qty > 1 ? 's' : ''}` : 'Pas encore obtenue — ouvre des boosters pour la décrocher.'}</div>` : ''}
          </div>
        </div>
      </div>`;
    const modal = $('.modal', root);
    const close = () => { root.innerHTML = ''; document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('.modal-close')) close(); });
    setupTilt($('.tilt-card', modal));
    $('.modal-close', modal).focus({ preventScroll: true });
  }

  function setupTilt(el) {
    if (!el || reduceMotion) return;
    const move = (x, y) => {
      const r = el.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (x - r.left) / r.width)), py = Math.min(1, Math.max(0, (y - r.top) / r.height));
      el.style.transform = `rotateY(${(px - .5) * 22}deg) rotateX(${(.5 - py) * 22}deg)`;
      el.style.setProperty('--gx', px * 100 + '%'); el.style.setProperty('--gy', py * 100 + '%');
      el.style.setProperty('--go', .55); el.style.setProperty('--ga', 90 + px * 60);
    };
    el.addEventListener('pointermove', e => move(e.clientX, e.clientY));
    el.addEventListener('pointerleave', () => { el.style.transform = ''; el.style.setProperty('--go', .35); });
    let t = 0;
    const idle = () => {
      if (!el.isConnected) return;
      if (!el.matches(':hover')) {
        t += .016;
        el.style.transform = `rotateY(${Math.sin(t) * 8}deg) rotateX(${Math.cos(t * .8) * 5}deg)`;
        el.style.setProperty('--gx', 50 + Math.sin(t) * 40 + '%');
        el.style.setProperty('--ga', 115 + Math.sin(t) * 30);
      }
      requestAnimationFrame(idle);
    };
    requestAnimationFrame(idle);
  }

  // =====================================================================
  // Vues
  // =====================================================================
  const app = $('#app');
  function view(html, cls = '') { app.innerHTML = `<div class="page ${cls}">${html}</div>`; return app.firstElementChild; }

  // ---------- Accueil ----------
  const HOME_CARDS = [
    { id: 'thomas', x: '50%', y: '26%', w: 'clamp(150px, 16vw, 240px)', ry: '0deg', rz: '0deg', z: '-260px', d: '.1s', glow: 'rgba(255,215,90,.45)', o: .45, f: 'blur(1px)', full: true },
    { id: 'lucas', x: '28%', y: '40%', w: 'clamp(130px, 14vw, 215px)', ry: '24deg', rz: '-7deg', z: '-40px', d: '.25s', glow: 'rgba(255,215,90,.35)', full: true },
    { id: 'malo', x: '72%', y: '40%', w: 'clamp(130px, 14vw, 215px)', ry: '-24deg', rz: '7deg', z: '-40px', d: '.35s', glow: 'rgba(255,215,90,.35)', full: true },
    { id: 'rim', x: '11%', y: '62%', w: 'clamp(110px, 11vw, 175px)', ry: '30deg', rz: '-12deg', z: '-160px', d: '.5s', glow: 'rgba(255,48,72,.4)' },
    { id: 'nino', x: '89%', y: '62%', w: 'clamp(110px, 11vw, 175px)', ry: '-30deg', rz: '12deg', z: '-160px', d: '.6s', glow: 'rgba(255,215,90,.35)' },
    { id: 'manon', x: '20%', y: '16%', w: 'clamp(90px, 8.5vw, 140px)', ry: '20deg', rz: '-16deg', z: '-320px', d: '.75s', glow: 'rgba(176,107,255,.4)', o: .55, f: 'blur(1.5px)' },
    { id: 'abder', x: '80%', y: '16%', w: 'clamp(90px, 8.5vw, 140px)', ry: '-20deg', rz: '16deg', z: '-320px', d: '.85s', glow: 'rgba(255,48,72,.4)', o: .55, f: 'blur(1.5px)' },
    { id: 'aristide', x: '4%', y: '24%', w: 'clamp(80px, 7vw, 120px)', ry: '30deg', rz: '-20deg', z: '-420px', d: '.95s', glow: 'rgba(63,176,255,.4)', o: .35, f: 'blur(2.5px)', desk: true },
    { id: 'elom', x: '96%', y: '24%', w: 'clamp(80px, 7vw, 120px)', ry: '-30deg', rz: '20deg', z: '-420px', d: '1.05s', glow: 'rgba(208,138,82,.4)', o: .35, f: 'blur(2.5px)', desk: true },
  ];
  const HOME_CARDS_MOBILE = [
    { id: 'thomas', x: '50%', y: '17%', w: '36vw', ry: '0deg', rz: '0deg', z: '0px', d: '.1s', glow: 'rgba(255,215,90,.5)', full: true },
    { id: 'lucas', x: '20%', y: '19%', w: '29vw', ry: '26deg', rz: '-9deg', z: '-80px', d: '.25s', glow: 'rgba(255,215,90,.4)', o: .85 },
    { id: 'malo', x: '80%', y: '19%', w: '29vw', ry: '-26deg', rz: '9deg', z: '-80px', d: '.35s', glow: 'rgba(255,215,90,.4)', o: .85 },
    { id: 'rim', x: '2%', y: '8%', w: '22vw', ry: '30deg', rz: '-16deg', z: '-200px', d: '.5s', glow: 'rgba(255,48,72,.4)', o: .5, f: 'blur(1.5px)' },
    { id: 'nino', x: '98%', y: '8%', w: '22vw', ry: '-30deg', rz: '16deg', z: '-200px', d: '.6s', glow: 'rgba(255,215,90,.4)', o: .5, f: 'blur(1.5px)' },
  ];

  function floatCards(list) {
    return list.filter(f => S.cardMap[f.id]).map((f, i) => {
      const c = S.cardMap[f.id];
      return `<div class="float-card" data-depth="${parseFloat(f.z) / -400 + .2}" style="--x:${f.x};--y:${f.y};--w:${f.w};--ry:${f.ry};--rz:${f.rz};--z:${f.z};--d:${f.d};--glow:${f.glow};--o:${f.o || 1};--f:${f.f || 'none'};--bob:${6 + (i % 3) * 1.5}s">
        <div class="fc-inner"><img src="${img(c, f.full ? 'full' : 'thumb')}" alt="" decoding="async"></div></div>`;
    }).join('');
  }

  function parallax(stage) {
    if (reduceMotion) return;
    const cards = $$('.float-card', stage);
    const onMove = (nx, ny) => {
      for (const el of cards) {
        const d = 1 - Number(el.dataset.depth || 0);
        el.style.setProperty('--px', (nx * 26 * d).toFixed(1) + 'px');
        el.style.setProperty('--py', (ny * 18 * d).toFixed(1) + 'px');
      }
    };
    const pm = e => onMove(e.clientX / innerWidth - .5, e.clientY / innerHeight - .5);
    window.addEventListener('pointermove', pm, { passive: true });
    const stop = () => { window.removeEventListener('pointermove', pm); window.removeEventListener('hashchange', stop); };
    window.addEventListener('hashchange', stop);
  }

  function viewHome() {
    const logged = !!S.user;
    const b = S.boosters;
    const n = b ? b.available : 0;
    app.innerHTML = `
      <section class="home">
        <div class="home-stage">${floatCards(isMobile() ? HOME_CARDS_MOBILE : HOME_CARDS)}</div>
        <div class="home-hero">
          <h1 class="logo-big" aria-label="CHAUBET ULTIMATE">
            <span class="lb-crown"></span>
            <span class="lb-1" data-text="CHAUBET">CHAUBET</span>
            <span class="lb-2">ULTIMATE</span>
          </h1>
          <p class="home-tag">${logged ? `Content de te revoir, <b>${esc(S.user.username)}</b>. ${S.cards.length} cartes à collectionner — qui décrochera les Or brillants ?`
            : `Ouvre des boosters, révèle des cartes de légende et complète la collection des <b>${S.cards.length}</b> cartes.`}</p>
          <div class="home-cta">
            ${logged ? `
              <button class="btn btn-gold btn-lg open-cta" id="home-open" ${n ? '' : 'disabled'}>
                ${n ? '<span class="open-cta-ring"></span>' : ''}Ouvrir un booster <span class="cta-count">${n}</span>
              </button>
              <div class="timer-line">
                <div class="pack-dots">${Array.from({ length: b ? b.max : 5 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
                ${n >= (b ? b.max : 5) ? '<span>Stock plein</span>' : `${I.clock}<span>Prochain booster dans</span><b data-timer></b>`}
              </div>`
            : `
              <a class="btn btn-gold btn-lg open-cta" href="#/inscription"><span class="open-cta-ring"></span>Jouer — 3 boosters offerts</a>
              <a class="btn btn-ghost" href="#/connexion">J'ai déjà un compte</a>`}
          </div>
          <div class="quick-links">
            <a class="quick panel" href="#/collection"><span class="q-ico">${I.coll}</span><span><b>Ma collection</b><small id="q-coll">${logged ? '…' : 'Connecte-toi'}</small></span></a>
            <a class="quick panel" href="#/catalogue"><span class="q-ico">${I.cards}</span><span><b>Catalogue</b><small>${S.cards.length} cartes</small></span></a>
          </div>
        </div>
      </section>`;
    parallax($('.home-stage'));
    const btn = $('#home-open');
    if (btn) btn.addEventListener('click', openBoosterFlow);
    tick();
    if (logged) {
      (S.collection ? Promise.resolve() : loadCollection()).then(() => {
        const el = $('#q-coll');
        if (!el) return;
        const owned = S.cards.filter(c => S.collection.has(c.id)).length;
        el.textContent = `${owned}/${S.cards.length} · ${Math.round(owned / S.cards.length * 100)} %`;
      }).catch(() => {});
    }
  }

  // ---------- Booster ----------
  function viewBooster() {
    const b = S.boosters;
    const n = b.available;
    const odds = S.rarities;
    const p = view(`
      <div class="booster-page">
        <div class="pack-show">${packSvg()}</div>
        <div class="booster-info">
          <div>
            <div class="eyebrow">Booster officiel · ${S.rules.CARDS_PER_PACK} cartes</div>
            <h1 class="title">Ouvrir un <span class="gold">booster</span></h1>
            <p class="lead">Chaque carte est tirée par le serveur selon sa rareté. Plus elle est rare, plus son apparition est spectaculaire.</p>
          </div>
          <div class="stock-slots" aria-label="${n} boosters sur ${b.max}">${Array.from({ length: b.max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
          <div class="timer-line">${n >= b.max ? '<span>Stock plein — la recharge reprendra dès que tu ouvres un booster.</span>'
            : `${I.clock}<span>+1 booster dans</span><b data-timer></b><span class="muted">(1 toutes les 3 h, max ${b.max})</span>`}</div>
          <button class="btn btn-gold btn-lg" id="open-btn" ${n ? '' : 'disabled'}>${n ? `Ouvrir · ${n} disponible${n > 1 ? 's' : ''}` : 'Aucun booster disponible'}</button>
          <div>
            <div class="h3">Chances par carte</div>
            <div class="odds">${odds.map(r => `<div class="odd r-${r.id} ${r.odds ? '' : 'off'}"><span><i class="rdot"></i>${esc(r.label)}</span><b>${r.odds ? (r.odds * 100).toFixed(1).replace('.0', '') + ' %' : '—'}</b></div>`).join('')}</div>
          </div>
        </div>
      </div>`);
    $('#open-btn', p).addEventListener('click', openBoosterFlow);
    tick();
  }

  // ---------- Catalogue ----------
  function viewCatalogue() {
    const F = S.catalogFilter;
    const positions = [...new Set(S.cards.map(c => c.position))].sort();
    const presentRarities = S.rarities.filter(r => S.cards.some(c => c.rarity === r.id));
    const p = view(`
      <div class="page-head">
        <div><div class="eyebrow">Catalogue officiel</div><h1 class="title">Toutes les <span class="gold">cartes</span></h1>
          <p class="lead">Toutes les cartes du jeu, même celles que tu ne possèdes pas encore.</p></div>
        <div class="counter-big"><b>${S.cards.length}</b><span>cartes<br>disponibles</span></div>
      </div>
      <div class="filters panel">
        <div class="filter-row">
          <label class="search"><span class="sr-only">Rechercher un nom</span>${I.search}<input class="input" id="f-q" type="search" placeholder="Rechercher un joueur…" value="${esc(F.q)}" autocomplete="off"></label>
          <label class="select-wrap"><span class="sr-only">Poste</span><select class="select" id="f-pos"><option value="">Tous les postes</option>${positions.map(x => `<option ${F.position === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="select-wrap"><span class="sr-only">Trier</span><select class="select" id="f-sort">
            <option value="rating-desc" ${F.sort === 'rating-desc' ? 'selected' : ''}>Note décroissante</option>
            <option value="rating-asc" ${F.sort === 'rating-asc' ? 'selected' : ''}>Note croissante</option>
            <option value="name" ${F.sort === 'name' ? 'selected' : ''}>Nom (A → Z)</option></select></label>
        </div>
        <div class="filter-row">
          <div class="chips" id="f-rar"><button class="chip ${F.rarities.size ? '' : 'on'}" data-r="">Toutes</button>${presentRarities.map(r => `<button class="chip r-${r.id} ${F.rarities.has(r.id) ? 'on' : ''}" data-r="${r.id}"><i class="rdot"></i>${esc(r.label)}</button>`).join('')}</div>
        </div>
        <div class="filter-row">
          <div class="range-box"><label>Note</label>
            <div class="dual"><div class="track"><i id="f-track"></i></div>
              <input type="range" id="f-min" min="40" max="99" value="${F.min}" aria-label="Note minimum">
              <input type="range" id="f-max" min="40" max="99" value="${F.max}" aria-label="Note maximum"></div>
            <output id="f-out"></output></div>
          <div class="result-count" id="f-count"></div>
        </div>
      </div>
      <div class="card-grid" id="grid"></div>`);
    const grid = $('#grid', p);
    bindTiles(grid);
    const draw = () => {
      const q = norm(F.q);
      let list = S.cards.filter(c =>
        (!q || norm(c.name).includes(q)) && (!F.position || c.position === F.position) &&
        (!F.rarities.size || F.rarities.has(c.rarity)) && c.rating >= F.min && c.rating <= F.max);
      list.sort(F.sort === 'name' ? (a, b) => norm(a.name).localeCompare(norm(b.name))
        : F.sort === 'rating-asc' ? (a, b) => a.rating - b.rating || norm(a.name).localeCompare(norm(b.name))
        : (a, b) => b.rating - a.rating || norm(a.name).localeCompare(norm(b.name)));
      grid.innerHTML = list.length ? list.map((c, i) => tile(c, { i })).join('')
        : `<div class="empty" style="grid-column:1/-1"><b>Aucune carte</b>Modifie les filtres pour voir plus de cartes.</div>`;
      $('#f-count', p).innerHTML = `<b>${list.length}</b>résultat${list.length > 1 ? 's' : ''} sur ${S.cards.length}`;
      $('#f-out', p).textContent = `${F.min} – ${F.max}`;
      const tr = $('#f-track', p);
      tr.style.left = ((F.min - 40) / 59 * 100) + '%'; tr.style.right = (100 - (F.max - 40) / 59 * 100) + '%';
    };
    $('#f-q', p).addEventListener('input', e => { F.q = e.target.value; draw(); });
    $('#f-pos', p).addEventListener('change', e => { F.position = e.target.value; draw(); });
    $('#f-sort', p).addEventListener('change', e => { F.sort = e.target.value; draw(); });
    $('#f-rar', p).addEventListener('click', e => {
      const b = e.target.closest('.chip'); if (!b) return;
      const r = b.dataset.r;
      if (!r) F.rarities.clear(); else F.rarities.has(r) ? F.rarities.delete(r) : F.rarities.add(r);
      $$('.chip', $('#f-rar', p)).forEach(ch => ch.classList.toggle('on', ch.dataset.r ? F.rarities.has(ch.dataset.r) : !F.rarities.size));
      draw();
    });
    const mn = $('#f-min', p), mx = $('#f-max', p);
    mn.addEventListener('input', () => { F.min = Math.min(+mn.value, F.max); mn.value = F.min; draw(); });
    mx.addEventListener('input', () => { F.max = Math.max(+mx.value, F.min); mx.value = F.max; draw(); });
    draw();
  }

  // ---------- Collection ----------
  async function viewCollection() {
    app.innerHTML = '<div class="loader"><i></i></div>';
    await loadCollection();
    const F = S.collFilter;
    const owned = S.cards.filter(c => S.collection.has(c.id));
    const total = [...S.collection.values()].reduce((s, q) => s + q, 0);
    const dups = [...S.collection.values()].reduce((s, q) => s + (q - 1), 0);
    const pct = S.cards.length ? Math.round(owned.length / S.cards.length * 1000) / 10 : 0;
    const present = S.rarities.filter(r => S.cards.some(c => c.rarity === r.id));
    const p = view(`
      <div class="page-head"><div><div class="eyebrow">${esc(S.user.username)}</div><h1 class="title">Ma <span class="gold">collection</span></h1></div></div>
      <div class="coll-hero panel">
        <div class="ring" style="--p:${pct}"><div><b>${String(pct).replace('.', ',')}%</b><small>complétée</small></div></div>
        <div>
          <div class="stat-row">
            <div class="stat"><b>${owned.length}<span class="muted" style="font-size:18px">/${S.cards.length}</span></b><span>Cartes différentes</span></div>
            <div class="stat"><b>${total}</b><span>Cartes obtenues</span></div>
            <div class="stat"><b>${S.cards.length - owned.length}</b><span>Manquantes</span></div>
            <div class="stat"><b>${dups}</b><span>Doublons</span></div>
          </div>
          <div class="rarity-bars">${present.map(r => {
            const t = S.cards.filter(c => c.rarity === r.id).length, o = owned.filter(c => c.rarity === r.id).length;
            return `<div class="rbar r-${r.id}">${esc(r.label)}<em>${o}/${t}</em><div><i style="width:${t ? o / t * 100 : 0}%"></i></div></div>`;
          }).join('')}</div>
        </div>
      </div>
      <div class="filter-row" style="margin-bottom:18px;justify-content:space-between">
        <div class="seg" id="c-view">${[['all', 'Toutes'], ['owned', 'Possédées'], ['missing', 'Manquantes'], ['dups', 'Doublons']].map(([k, l]) => `<button class="${F.view === k ? 'on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>
        <label class="select-wrap"><span class="sr-only">Rareté</span><select class="select" id="c-rar"><option value="">Toutes les raretés</option>${present.map(r => `<option value="${r.id}" ${F.rarity === r.id ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
      </div>
      ${owned.length ? '' : `<div class="panel" style="padding:18px;margin-bottom:18px;display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span>Ta collection est vide pour l'instant. Ouvre ton premier booster !</span><a class="btn btn-gold btn-sm" href="#/booster">Ouvrir un booster</a></div>`}
      <div class="card-grid dense" id="grid"></div>`);
    const grid = $('#grid', p);
    bindTiles(grid);
    const draw = () => {
      const retired = Object.values(S.cardMap).filter(c => !c.active && S.collection.has(c.id));
      let list = S.cards.concat(retired).sort((a, b) => rank(b) - rank(a) || b.rating - a.rating);
      if (F.rarity) list = list.filter(c => c.rarity === F.rarity);
      if (F.view === 'owned') list = list.filter(c => S.collection.has(c.id));
      if (F.view === 'missing') list = list.filter(c => !S.collection.has(c.id));
      if (F.view === 'dups') list = list.filter(c => (S.collection.get(c.id) || 0) > 1);
      grid.innerHTML = list.length ? list.map((c, i) => {
        const q = S.collection.get(c.id) || 0;
        return tile(c, { i, qty: q, missing: !q });
      }).join('') : `<div class="empty" style="grid-column:1/-1"><b>Rien ici</b>${F.view === 'dups' ? 'Aucun doublon pour le moment.' : F.view === 'missing' ? 'Bravo, tu as toutes ces cartes !' : 'Aucune carte.'}</div>`;
    };
    $('#c-view', p).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      F.view = b.dataset.v; $$('button', $('#c-view', p)).forEach(x => x.classList.toggle('on', x === b)); draw();
    });
    $('#c-rar', p).addEventListener('change', e => { F.rarity = e.target.value; draw(); });
    draw();
  }

  // ---------- Profil ----------
  async function viewProfile() {
    app.innerHTML = '<div class="loader"><i></i></div>';
    const [d] = await Promise.all([api('/api/profile'), S.collection ? null : loadCollection()]);
    setBoosters(d.boosters);
    const rarest = d.rarestCardId && S.cardMap[d.rarestCardId];
    const present = S.rarities.filter(r => d.byRarity[r.id] && d.byRarity[r.id].total);
    const p = view(`
      <div class="page-head"><div><div class="eyebrow">Profil du joueur</div><h1 class="title">Mon <span class="gold">profil</span></h1></div></div>
      <div class="profile-grid">
        <div class="panel profile-card ${d.isAdmin ? 'admin-theme' : ''}">
          <div class="p-head">
            <label class="p-avatar-wrap" title="Changer ma photo de profil">
              ${avatarOf({ username: d.username, avatarUrl: d.avatarUrl, isAdmin: d.isAdmin }, 'xl')}
              <span class="p-avatar-edit">Photo</span>
              <input type="file" id="av-file" accept="image/png,image/jpeg,image/webp" hidden>
            </label>
            <div><div class="p-name">${esc(d.username)}</div>${d.isAdmin ? adminBadge : ''}<div class="p-since">Joueur depuis le ${fmtDate(d.memberSince)}</div>
              ${d.avatarUrl ? '<button class="link-btn" id="av-remove">Retirer ma photo</button>' : ''}</div></div>
          <div class="p-stats">
            <div class="stat"><b>${d.boosters.available}<span class="muted" style="font-size:18px">/${d.boosters.max}</span></b><span>Boosters dispo</span></div>
            <div class="stat"><b>${d.boostersOpened}</b><span>Boosters ouverts</span></div>
            <div class="stat"><b>${String(d.completion).replace('.', ',')}%</b><span>Collection</span></div>
            <div class="stat"><b>${d.totalCards}</b><span>Cartes obtenues</span></div>
            <div class="stat"><b>${d.distinctCards}<span class="muted" style="font-size:18px">/${d.catalogSize}</span></b><span>Cartes différentes</span></div>
            <div class="stat"><b data-timer style="font-size:22px;line-height:1.6"></b><span>Prochain booster</span></div>
          </div>
          <div class="rarity-bars" style="margin-top:18px">${present.map(r => {
            const x = d.byRarity[r.id];
            return `<div class="rbar r-${r.id}">${esc(r.label)}<em>${x.owned}/${x.total}</em><div><i style="width:${x.owned / x.total * 100}%"></i></div></div>`;
          }).join('')}</div>
          <div style="display:flex;gap:10px;margin-top:22px;flex-wrap:wrap">
            <a class="btn btn-gold" href="#/booster">Ouvrir un booster</a>
            ${S.user.isAdmin ? '<a class="btn btn-ghost" href="#/admin">Page Admin</a>' : ''}
            <button class="btn btn-ghost" id="logout">Se déconnecter</button>
          </div>
        </div>
        <div style="display:grid;gap:18px;align-content:start">
          <div class="panel rarest ${rarest ? 'r-' + rarest.rarity : ''}" id="rarest">
            ${rarest ? `${tile(rarest, { qty: S.collection.get(rarest.id) || 0 }).replace('class="tile ', 'class="tile rarest-tile ')}
              <div><div class="h3">Carte la plus rare</div>${rpill(rarest.rarity)}<div class="p-name" style="margin-top:10px">${esc(rarest.name)}</div>
              <div class="muted" style="margin-top:4px;font-weight:700">${rarest.rating} · ${esc(rarest.position)}</div></div>`
              : `<div style="grid-column:1/-1"><div class="h3">Carte la plus rare</div><p class="muted" style="margin:0">Aucune carte pour l'instant. Ouvre ton premier booster !</p></div>`}
          </div>
          <div class="panel" style="padding:20px">
            <div class="h3">Dernières ouvertures</div>
            ${d.recentOpenings.length ? `<div class="history" id="hist">${d.recentOpenings.map(o => `
              <div class="h-item"><time>${fmtDateShort(o.openedAt)}</time><div class="h-cards">${o.cards.map(x => {
                const c = S.cardMap[x.cardId]; if (!c) return '';
                return `<button class="r-${c.rarity}" data-card="${c.id}" aria-label="${esc(c.name)}"><img src="${img(c, 'thumb')}" alt="" loading="lazy">${x.isNew ? '<span class="new">NEW</span>' : ''}</button>`;
              }).join('')}</div></div>`).join('')}</div>` : '<p class="muted" style="margin:0">Aucun booster ouvert pour le moment.</p>'}
          </div>
        </div>
      </div>`);
    bindTiles(p);
    $('#av-file', p).addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const data = await prepareAvatar(file);
        const r = await api('/api/me/avatar', { image: { data } });
        S.user.avatarUrl = r.avatarUrl; toast('Photo de profil mise à jour.', 'ok'); viewProfile();
      } catch (ex) { toast(ex.message, 'err'); }
    });
    const rmAv = $('#av-remove', p);
    if (rmAv) rmAv.addEventListener('click', async () => {
      try { await api('/api/me/avatar', { remove: true }); S.user.avatarUrl = null; toast('Photo retirée.', 'ok'); viewProfile(); }
      catch (ex) { toast(ex.message, 'err'); }
    });
    $('#logout', p).addEventListener('click', async () => {
      try { await api('/api/auth/logout', {}); } catch (_) { /* rien */ }
      S.user = null; S.collection = null; setBoosters(null);
      toast('À bientôt !', 'ok');
      location.hash = '#/';
    });
    tick();
  }

  // ---------- Connexion / inscription ----------
  function viewAuth(mode) {
    const reg = mode === 'register';
    const next = new URLSearchParams(location.hash.split('?')[1] || '').get('next') || '/';
    app.innerHTML = `<div class="page"><div class="auth-wrap">
      <div class="auth-deco">${floatCards([
        { id: 'pierrick', x: '12%', y: '40%', w: '190px', ry: '28deg', rz: '-10deg', z: '-100px', d: '.1s', glow: 'rgba(255,215,90,.35)', o: .5 },
        { id: 'velas', x: '88%', y: '45%', w: '190px', ry: '-28deg', rz: '10deg', z: '-100px', d: '.2s', glow: 'rgba(255,48,72,.35)', o: .5 },
      ])}</div>
      <form class="auth-card panel" id="auth-form" novalidate>
        <div class="eyebrow" style="text-align:center">CHAUBET ULTIMATE</div>
        <h1 class="title">${reg ? 'Créer un <span class="gold">compte</span>' : 'Se <span class="gold">connecter</span>'}</h1>
        <p class="lead">${reg ? 'Un pseudonyme et un mot de passe, c\'est tout.' : 'Retrouve ta collection et tes boosters.'}</p>
        ${reg ? `<div class="gift">${miniPack().replace('class="pp-icon"', '')}<span>Cadeau de bienvenue : <b style="color:var(--gold-1)">3 boosters offerts</b> dès la création du compte.</span></div>` : ''}
        <div class="field"><label for="a-user">Pseudonyme</label><input class="input" id="a-user" name="username" autocomplete="username" maxlength="20" required autocapitalize="off" spellcheck="false"></div>
        <div class="field"><label for="a-pass">Mot de passe</label><input class="input" id="a-pass" name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="6"></div>
        ${reg ? '<div class="field"><label for="a-pass2">Confirmer le mot de passe</label><input class="input" id="a-pass2" type="password" autocomplete="new-password" required></div>' : ''}
        <div class="form-error" id="a-err" role="alert"></div>
        <button class="btn btn-gold btn-block btn-lg" type="submit">${reg ? 'Créer mon compte' : 'Connexion'}</button>
        <div class="auth-switch">${reg ? 'Déjà un compte ? <a href="#/connexion">Se connecter</a>' : 'Pas encore de compte ? <a href="#/inscription">Créer un compte</a>'}</div>
      </form></div></div>`;
    const form = $('#auth-form');
    const err = $('#a-err');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      err.textContent = '';
      const username = $('#a-user').value.trim(), password = $('#a-pass').value;
      if (username.length < 3) return (err.textContent = 'Le pseudonyme doit faire au moins 3 caractères.');
      if (password.length < 6) return (err.textContent = 'Le mot de passe doit faire au moins 6 caractères.');
      if (reg && password !== $('#a-pass2').value) return (err.textContent = 'Les deux mots de passe ne correspondent pas.');
      const btn = $('button[type=submit]', form);
      btn.disabled = true;
      try {
        await api(reg ? '/api/auth/register' : '/api/auth/login', { username, password });
        S.collection = null;
        await loadMe();
        toast(reg ? `Bienvenue ${S.user.username} ! 3 boosters t'attendent 🎁` : `Bon retour, ${S.user.username} !`, 'ok');
        location.hash = '#' + (reg ? '/booster' : next);
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
      }
    });
    $('#a-user').focus({ preventScroll: true });
  }

  // ---------- Amis ----------
  const hueOf = name => [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  // p = { username, avatarUrl, isAdmin } ; cls = classes supplémentaires (big, xl…)
  const avatarOf = (p, cls = '') => {
    if (typeof p === 'string') p = { username: p };
    return `<span class="f-avatar ${cls} ${p.isAdmin ? 'is-admin' : ''}" style="--h:${hueOf(p.username)}">${p.avatarUrl
      ? `<img src="${esc(p.avatarUrl)}" alt="" loading="lazy">` : esc(p.username[0].toUpperCase())}${p.isAdmin ? '<i class="crown-pin"></i>' : ''}</span>`;
  };
  const adminBadge = '<span class="admin-badge"><i></i>Admin</span>';

  // Photo de profil : recadrage carré au centre et réduction dans le navigateur.
  async function prepareAvatar(file) {
    if (!/^image\//.test(file.type)) throw new Error('Choisis une image (PNG, JPG, WebP).');
    const src = await loadImage(file);
    const side = Math.min(src.width, src.height);
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
    const ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, 256, 256);
    let blob = await new Promise(r => cv.toBlob(r, 'image/webp', .86));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .88));
    return fileToB64(blob);
  }

  async function refreshPending() {
    try { const d = await api('/api/me'); if (d.user && S.user) { S.user.pendingFriends = d.user.pendingFriends; renderChrome(); } } catch (_) { /* rien */ }
  }

  async function viewFriends() {
    app.innerHTML = '<div class="loader"><i></i></div>';
    const d = await api('/api/friends');
    if (S.user) { S.user.pendingFriends = d.incoming.length; renderChrome(); }
    const ranking = [{ ...d.me, isMe: true }, ...d.friends].sort((a, b) => b.completion - a.completion || b.total - a.total);
    const p = view(`
      <div class="page-head"><div><div class="eyebrow">Entre amis</div><h1 class="title">Mes <span class="gold">amis</span></h1>
        <p class="lead">Ajoute tes amis avec leur pseudo, compare vos collections et regarde qui a décroché les cartes les plus rares.</p></div></div>
      <form class="panel f-add" id="f-add" novalidate>
        <label for="f-user" class="sr-only">Pseudo de ton ami</label>
        <div class="search">${I.friends}<input class="input" id="f-user" placeholder="Pseudo de ton ami…" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
        <button class="btn btn-gold" type="submit">Envoyer une demande</button>
        <div class="form-error" id="f-err" role="alert"></div>
      </form>
      ${d.incoming.length ? `<div class="panel f-section"><div class="h3">Demandes reçues · ${d.incoming.length}</div>
        <div class="f-list">${d.incoming.map(r => `<div class="f-row">${avatarOf(r)}<div class="f-main"><b>${esc(r.username)}${r.isAdmin ? ' ' + adminBadge : ''}</b><span>veut devenir ton ami</span></div>
          <div class="f-actions"><button class="btn btn-gold btn-sm" data-accept="${r.requestId}">Accepter</button><button class="btn btn-ghost btn-sm" data-decline="${r.requestId}">Refuser</button></div></div>`).join('')}</div></div>` : ''}
      <div class="panel f-section">
        <div class="h3">Classement</div>
        ${d.friends.length ? '' : `<p class="muted" style="margin:0 0 14px">Tu n'as pas encore d'amis ici. Envoie une demande avec le pseudo d'un ami : dès qu'il accepte, il apparaît dans ce classement.</p>`}
        <div class="f-list">${ranking.map((f, i) => {
          const rare = f.rarestCardId && S.cardMap[f.rarestCardId];
          return `<${f.isMe ? 'div' : 'a'} class="f-row f-rank ${f.isMe ? 'me' : ''} ${f.isAdmin ? 'admin-row' : ''}" ${f.isMe ? '' : `href="#/amis/${encodeURIComponent(f.username)}"`}>
            <span class="f-pos ${i < 3 ? 'top' + (i + 1) : ''}">${i + 1}</span>${avatarOf(f)}
            <div class="f-main"><b>${esc(f.username)}${f.isAdmin ? ' ' + adminBadge : ''}${f.isMe ? ' <em>(toi)</em>' : ''}</b>
              <div class="f-bar"><i style="width:${f.completion}%"></i></div>
              <span>${f.distinct}/${d.catalogSize} cartes · ${f.total} obtenues · ${f.boostersOpened} boosters</span></div>
            <span class="f-pct">${String(f.completion).replace('.', ',')}%</span>
            ${rare ? `<img class="f-rare r-${rare.rarity}" src="${rare.thumbUrl}" alt="Carte la plus rare : ${esc(rare.name)}" title="Carte la plus rare : ${esc(rare.name)}" loading="lazy">` : '<span class="f-rare empty"></span>'}
            ${f.isMe ? '' : '<span class="f-go">›</span>'}
          </${f.isMe ? 'div' : 'a'}>`;
        }).join('')}</div>
      </div>
      ${d.outgoing.length ? `<div class="panel f-section"><div class="h3">Demandes envoyées</div><div class="f-list">${d.outgoing.map(r => `<div class="f-row">${avatarOf(r)}<div class="f-main"><b>${esc(r.username)}</b><span>en attente de réponse</span></div>
        <div class="f-actions"><button class="btn btn-ghost btn-sm" data-cancel="${esc(r.username)}">Annuler</button></div></div>`).join('')}</div></div>` : ''}`);
    const form = $('#f-add', p);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const input = $('#f-user', form), err = $('#f-err', form), btn = $('button', form);
      err.textContent = '';
      if (!input.value.trim()) { err.textContent = 'Écris le pseudo de ton ami.'; return; }
      btn.disabled = true;
      try {
        const r = await api('/api/friends/request', { username: input.value.trim() });
        toast(r.status === 'accepted' ? `Tu es maintenant ami avec ${r.username} 🎉` : `Demande envoyée à ${r.username}.`, 'ok');
        viewFriends();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    });
    p.addEventListener('click', async e => {
      const a = e.target.closest('[data-accept],[data-decline],[data-cancel]');
      if (!a) return;
      a.disabled = true;
      try {
        if (a.dataset.cancel) await api('/api/friends/remove', { username: a.dataset.cancel });
        else await api('/api/friends/respond', { requestId: Number(a.dataset.accept || a.dataset.decline), accept: !!a.dataset.accept });
        if (a.dataset.accept) toast('Nouvel ami ajouté 🎉', 'ok');
        viewFriends();
      } catch (ex) { toast(ex.message, 'err'); a.disabled = false; }
    });
  }

  async function viewFriendCollection(name) {
    app.innerHTML = '<div class="loader"><i></i></div>';
    const [d] = await Promise.all([api('/api/friends/u/' + encodeURIComponent(name)), loadCollection()]);
    const theirs = new Map(d.owned.map(o => [o.cardId, o.quantity]));
    const F = { view: 'all' };
    const onlyThem = S.cards.filter(c => theirs.has(c.id) && !S.collection.has(c.id)).length;
    const onlyMe = S.cards.filter(c => S.collection.has(c.id) && !theirs.has(c.id)).length;
    const p = view(`
      <a class="back-link" href="#/amis">← Mes amis</a>
      <div class="panel f-hero ${d.isAdmin ? 'admin-theme' : ''}">
        ${avatarOf(d, 'big')}
        <div class="f-hero-main"><div class="eyebrow">Collection de</div><div class="p-name">${esc(d.username)}</div>${d.isAdmin ? adminBadge : ''}
          <div class="f-bar" style="margin-top:10px"><i style="width:${d.completion}%"></i></div></div>
        <div class="stat-row f-stats">
          <div class="stat"><b>${String(d.completion).replace('.', ',')}%</b><span>Collection</span></div>
          <div class="stat"><b>${d.distinct}<span class="muted" style="font-size:18px">/${S.cards.length}</span></b><span>Différentes</span></div>
          <div class="stat"><b>${d.total}</b><span>Obtenues</span></div>
          <div class="stat"><b>${d.boostersOpened}</b><span>Boosters ouverts</span></div>
        </div>
      </div>
      <div class="filter-row" style="margin:20px 0 18px;justify-content:space-between">
        <div class="seg" id="fc-view">${[['all', 'Toutes'], ['theirs', 'Ses cartes'], ['onlythem', `Il l'a, pas moi · ${onlyThem}`], ['onlyme', `Je l'ai, pas lui · ${onlyMe}`]]
          .map(([k, l]) => `<button class="${k === F.view ? 'on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>
      </div>
      <div class="card-grid dense" id="grid"></div>
      <div class="f-danger"><button class="btn btn-ghost btn-sm" id="f-remove">Retirer ${esc(d.username)} de mes amis</button></div>`);
    const grid = $('#grid', p);
    bindTiles(grid);
    const draw = () => {
      let list = S.cards.slice().sort((a, b) => rank(b) - rank(a) || b.rating - a.rating);
      if (F.view === 'theirs') list = list.filter(c => theirs.has(c.id));
      if (F.view === 'onlythem') list = list.filter(c => theirs.has(c.id) && !S.collection.has(c.id));
      if (F.view === 'onlyme') list = list.filter(c => S.collection.has(c.id) && !theirs.has(c.id));
      grid.innerHTML = list.length ? list.map((c, i) => {
        const q = theirs.get(c.id) || 0;
        const mine = S.collection.has(c.id);
        return tile(c, { i, qty: q, missing: !q, extra: `<span class="mine-tag ${mine ? 'yes' : 'no'}">${mine ? '✓ Toi aussi' : 'Pas toi'}</span>` });
      }).join('') : `<div class="empty" style="grid-column:1/-1"><b>Rien ici</b>Aucune carte dans cette catégorie.</div>`;
    };
    $('#fc-view', p).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      F.view = b.dataset.v; $$('button', $('#fc-view', p)).forEach(x => x.classList.toggle('on', x === b)); draw();
    });
    const rm = $('#f-remove', p);
    rm.addEventListener('click', async () => {
      if (!rm.dataset.confirm) { rm.dataset.confirm = '1'; rm.textContent = 'Confirmer : retirer ' + d.username + ' ?'; rm.classList.add('btn-red'); return; }
      try { await api('/api/friends/remove', { username: d.username }); toast(`${d.username} a été retiré de tes amis.`, 'ok'); location.hash = '#/amis'; }
      catch (ex) { toast(ex.message, 'err'); }
    });
    draw();
  }

  // ---------- Administration ----------
  const AD = { tab: 'cards', q: '', status: 'all', data: null, edit: null };

  function fileToB64(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  }
  async function loadImage(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch (_) { /* repli */ } }
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Image illisible.')); im.src = URL.createObjectURL(file); });
  }
  // Recadre au format 2:3 (centré) et réduit l'image dans le navigateur avant l'envoi.
  async function prepareImage(file) {
    if (!/^image\//.test(file.type)) throw new Error('Choisis un fichier image (PNG, JPG, WebP).');
    const src = await loadImage(file);
    const sw = src.width, sh = src.height;
    const target = 2 / 3;
    let cw = sw, ch = sh, cx = 0, cy = 0;
    if (sw / sh > target) { cw = Math.round(sh * target); cx = Math.round((sw - cw) / 2); } else { ch = Math.round(sw / target); cy = Math.round((sh - ch) / 2); }
    const render = async (w, h, q) => {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, cx, cy, cw, ch, 0, 0, w, h);
      let blob = await new Promise(r => cv.toBlob(r, 'image/webp', q));
      if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q));
      return blob;
    };
    const full = await render(800, 1200, .88), thumb = await render(360, 540, .82);
    return { full: { data: await fileToB64(full) }, thumb: { data: await fileToB64(thumb) }, preview: URL.createObjectURL(full),
      warning: Math.abs(sw / sh - target) > .03 ? 'L\'image n\'était pas au format 2:3 : elle a été recadrée au centre.' : '' };
  }

  async function viewAdmin() {
    app.innerHTML = '<div class="loader"><i></i></div>';
    AD.data = await api('/api/admin/cards');
    const d = AD.data;
    const active = d.cards.filter(c => c.active);
    const p = view(`
      <div class="page-head"><div><div class="eyebrow">Administration</div><h1 class="title">Gestion du <span class="gold">jeu</span></h1>
        <p class="lead">Ajoute des cartes, corrige-les ou règle les probabilités. Les changements sont visibles immédiatement par tous les joueurs.</p></div>
        <div class="admin-kpis"><div><b>${active.length}</b><span>cartes en jeu</span></div><div><b>${d.totals.players}</b><span>joueurs</span></div><div><b>${d.totals.openings}</b><span>boosters ouverts</span></div></div>
      </div>
      <div class="seg admin-tabs" id="ad-tabs">${[['cards', 'Cartes'], ['form', AD.edit ? 'Modifier la carte' : 'Ajouter une carte'], ['odds', 'Probabilités'], ...(S.user.isOwner ? [['team', 'Admins']] : [])].map(([k, l]) => `<button class="${AD.tab === k ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div>
      <div id="ad-body" style="margin-top:18px"></div>`);
    $('#ad-tabs', p).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.t === 'form' && AD.tab !== 'form') AD.edit = AD.edit || null;
      AD.tab = b.dataset.t; viewAdmin();
    });
    const body = $('#ad-body', p);
    if (AD.tab === 'cards') adminCards(body);
    else if (AD.tab === 'form') adminForm(body);
    else if (AD.tab === 'team' && S.user.isOwner) await adminTeam(body);
    else adminOdds(body);
  }

  function adminCards(body) {
    const d = AD.data;
    body.innerHTML = `
      <div class="filters panel"><div class="filter-row">
        <label class="search"><span class="sr-only">Rechercher</span>${I.search}<input class="input" id="ad-q" type="search" placeholder="Rechercher une carte…" value="${esc(AD.q)}"></label>
        <label class="select-wrap"><span class="sr-only">Statut</span><select class="select" id="ad-st">
          <option value="all">Toutes (${d.cards.length})</option><option value="on" ${AD.status === 'on' ? 'selected' : ''}>En jeu</option><option value="off" ${AD.status === 'off' ? 'selected' : ''}>Retirées</option></select></label>
        <button class="btn btn-gold" id="ad-new">+ Ajouter une carte</button>
      </div></div>
      <div class="admin-list" id="ad-list"></div>`;
    const draw = () => {
      const q = norm(AD.q);
      const list = d.cards.filter(c => (!q || norm(c.name).includes(q) || c.id.includes(q)) && (AD.status === 'all' || (AD.status === 'on') === c.active))
        .sort((a, b) => b.rating - a.rating || norm(a.name).localeCompare(norm(b.name)));
      $('#ad-list', body).innerHTML = list.length ? list.map(c => `
        <div class="ad-row r-${c.rarity} ${c.active ? '' : 'off'}">
          <img src="${c.thumbUrl}" alt="" loading="lazy">
          <div class="ad-main"><b>${esc(c.name)}</b><span>${c.rating} · ${esc(c.position)} · ${c.nation ? esc((FLAGS[c.nation] || {}).name || c.nation) : '—'}</span></div>
          <div class="ad-rar">${rpill(c.rarity)}</div>
          <div class="ad-own"><b>${c.players}</b> joueur${c.players > 1 ? 's' : ''}<br><span>${c.copies} ex.</span></div>
          <div class="ad-status">${c.active ? '<span class="dot-on">En jeu</span>' : '<span class="dot-off">Retirée</span>'}</div>
          <button class="btn btn-ghost btn-sm" data-edit="${c.id}">Modifier</button>
        </div>`).join('') : '<div class="empty"><b>Aucune carte</b></div>';
    };
    $('#ad-q', body).addEventListener('input', e => { AD.q = e.target.value; draw(); });
    $('#ad-st', body).addEventListener('change', e => { AD.status = e.target.value; draw(); });
    $('#ad-new', body).addEventListener('click', () => { AD.edit = null; AD.tab = 'form'; viewAdmin(); });
    $('#ad-list', body).addEventListener('click', e => {
      const b = e.target.closest('[data-edit]'); if (!b) return;
      AD.edit = b.dataset.edit; AD.tab = 'form'; viewAdmin();
    });
    draw();
  }

  // Photo de la personne pour le générateur : réduite (max 1100 px), transparence conservée.
  async function preparePhoto(file) {
    if (!/^image\//.test(file.type)) throw new Error('Choisis une image (PNG, JPG, WebP).');
    const src = await loadImage(file);
    const k = Math.min(1, 1100 / Math.max(src.width, src.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(src.width * k); cv.height = Math.round(src.height * k);
    cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
    const cutout = CardForge.hasTransparency(cv);
    let blob = await new Promise(r => cv.toBlob(r, 'image/webp', .9));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => cv.toBlob(r, cutout ? 'image/png' : 'image/jpeg', .9));
    return { canvas: cv, cutout, data: await fileToB64(blob) };
  }
  function loadUrl(url) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Photo introuvable.')); im.src = url; });
  }
  async function canvasB64(cv, w, h, q) {
    let src = cv;
    if (w) { src = document.createElement('canvas'); src.width = w; src.height = h; const x = src.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cv, 0, 0, w, h); }
    let blob = await new Promise(r => src.toBlob(r, 'image/webp', q));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => src.toBlob(r, 'image/jpeg', q));
    return fileToB64(blob);
  }

  function adminForm(body) {
    const d = AD.data;
    const c = AD.edit ? d.cards.find(x => x.id === AD.edit) : null;
    const st = c ? c.stats : {};
    const positions = [...new Set(d.cards.map(x => x.position))].sort();
    const nations = Object.entries(FLAGS).sort((a, b) => a[1].name.localeCompare(b[1].name, 'fr'));
    const autoRarity = n => { const r = d.rarities.find(x => n >= x.min && n <= x.max); return r ? r.id : (n < 40 ? 'bronze' : 'ultra_brillant'); };
    const isAuto = !c || c.rarity === autoRarity(c.rating);
    // Mode : « gen » = la carte est fabriquée à partir d'une photo ; « file » = image de carte déjà prête.
    let mode = !c || c.gen ? 'gen' : 'file';
    const G = { photo: null, source: null, cutout: false, zoom: 1, x: 0, y: 0, ...(c && c.gen ? c.gen : {}) };
    body.innerHTML = `
      <form class="admin-form panel" id="ad-form" novalidate>
        <div class="af-image">
          <div class="seg af-mode" id="ad-mode"><button type="button" data-m="gen">Créer la carte</button><button type="button" data-m="file">Image déjà prête</button></div>
          <div id="gen-box">
            <div class="forge-stage"><canvas id="forge" width="800" height="1200"></canvas>
              <div class="forge-empty" id="forge-empty">${I.user}<b>Ajoute la photo de la personne</b><small>La carte se dessine toute seule avec les infos du formulaire.</small></div></div>
            <label class="btn btn-gold btn-block af-pick"><input type="file" id="gen-file" accept="image/png,image/jpeg,image/webp" hidden>${c && c.gen ? 'Changer la photo' : 'Choisir la photo'}</label>
            <div class="forge-ctrl" id="forge-ctrl">
              <label>Zoom<input type="range" id="g-zoom" min="0.5" max="2.5" step="0.01" value="${G.zoom}"></label>
              <label>Gauche / droite<input type="range" id="g-x" min="-1" max="1" step="0.01" value="${G.x}"></label>
              <label>Haut / bas<input type="range" id="g-y" min="-1" max="1" step="0.01" value="${G.y}"></label>
              <button type="button" class="link-btn" id="g-reset">Recentrer</button>
            </div>
            <p class="af-warn" id="gen-note"></p>
          </div>
          <div id="file-box">
            <label class="drop ${c ? 'has' : ''}" id="ad-drop">
              <input type="file" id="ad-file" accept="image/png,image/jpeg,image/webp" hidden>
              <img id="ad-prev" src="${c ? c.imageUrl : ''}" alt="" ${c ? '' : 'hidden'}>
              <span class="drop-txt">${I.pack}<b>${c ? 'Changer l\'image' : 'Choisir l\'image de la carte'}</b><small>Glisse le fichier ici ou touche pour choisir · PNG, JPG ou WebP · format portrait 2:3</small></span>
            </label>
            <p class="af-warn" id="ad-warn"></p>
          </div>
        </div>
        <div class="af-fields">
          <div class="h3">${c ? 'Modifier · ' + esc(c.name) : 'Nouvelle carte'}</div>
          <div class="af-grid">
            <div class="field span2"><label for="f-name">Nom (affiché sur la carte)</label><input class="input" id="f-name" maxlength="30" value="${esc(c ? c.name : '')}" required></div>
            <div class="field"><label for="f-rating">Note générale</label><input class="input" id="f-rating" type="number" min="1" max="99" inputmode="numeric" value="${c ? c.rating : ''}" required></div>
            <div class="field"><label for="f-pos">Poste</label><input class="input" id="f-pos" list="f-pos-list" maxlength="8" value="${esc(c ? c.position : '')}" required autocapitalize="characters"><datalist id="f-pos-list">${positions.map(x => `<option value="${esc(x)}">`).join('')}</datalist></div>
            <div class="field"><label for="f-nat">Pays</label><select class="select" id="f-nat"><option value="">— Aucun —</option>${nations.map(([k, v]) => `<option value="${k}" ${(c ? c.nation : 'FR') === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
            <div class="field"><label for="f-rar">Rareté</label><select class="select" id="f-rar"><option value="auto">Automatique (selon la note)</option>${d.rarities.map(r => `<option value="${r.id}" ${!isAuto && c.rarity === r.id ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></div>
          </div>
          <div class="h3" style="margin-top:8px">Statistiques</div>
          <div class="af-stats">${STAT_KEYS.map(k => `<div class="field"><label for="s-${k}">${k}</label><input class="input" id="s-${k}" type="number" min="0" max="99" inputmode="numeric" value="${st[k] ?? ''}" required></div>`).join('')}</div>
          <label class="toggle"><input type="checkbox" id="f-active" ${!c || c.active ? 'checked' : ''}><span></span>Carte en jeu (peut sortir dans les boosters)</label>
          <div class="af-preview" id="ad-preview"></div>
          <div class="form-error" id="ad-err" role="alert"></div>
          <div class="af-actions">
            <button class="btn btn-gold" type="submit">${c ? 'Enregistrer les modifications' : 'Ajouter la carte'}</button>
            <button class="btn btn-ghost" type="button" id="ad-cancel">${c ? 'Annuler' : 'Vider le formulaire'}</button>
          </div>
          ${c ? `<div class="af-danger">
            <div><b>Supprimer cette carte</b><span>${c.players ? `Elle disparaît du jeu et de la collection ${c.players > 1 ? `des ${c.players} joueurs qui l'ont` : 'du joueur qui l\'a'} (${c.copies} exemplaire${c.copies > 1 ? 's' : ''}).` : 'Aucun joueur ne l\'a encore : elle disparaît simplement du jeu.'} Impossible d'annuler. Pour seulement l'enlever des boosters, décoche plutôt « Carte en jeu ».</span></div>
            <button class="btn btn-ghost btn-sm" type="button" id="ad-delete">Supprimer</button>
          </div>` : ''}
        </div>
      </form>`;
    let image = null;
    const f = $('#ad-form', body);
    const canvas = $('#forge', f);
    const val = id => $(id, f).value;
    const currentRarity = () => { const n = Number(val('#f-rating')); const sel = val('#f-rar'); return sel === 'auto' ? (n ? autoRarity(n) : null) : sel; };
    const formInfo = () => ({
      name: val('#f-name').trim() || 'NOM', rating: val('#f-rating') || '', position: val('#f-pos') || '',
      rarity: currentRarity() || 'bronze', flagSvg: (FLAGS[val('#f-nat')] || {}).svg || null,
      stats: Object.fromEntries(STAT_KEYS.map(k => [k, val('#s-' + k)])),
    });
    let drawing = false, again = false;
    const draw = async () => {
      if (mode !== 'gen' || !G.photo) return;
      if (drawing) { again = true; return; }
      drawing = true;
      try { await CardForge.render(canvas, { ...formInfo(), photo: G.photo, cutout: G.cutout, zoom: G.zoom, x: G.x, y: G.y }); }
      catch (e) { console.error(e); }
      drawing = false;
      if (again) { again = false; draw(); }
    };
    const showMode = () => {
      $$('#ad-mode button', f).forEach(b => b.classList.toggle('on', b.dataset.m === mode));
      $('#gen-box', f).hidden = mode !== 'gen'; $('#file-box', f).hidden = mode !== 'file';
      $('#forge-empty', f).hidden = !!G.photo; $('#forge-ctrl', f).hidden = !G.photo;
      draw();
    };
    const note = () => {
      $('#gen-note', f).innerHTML = !G.photo ? 'Conseil : une photo <b>détourée</b> (fond transparent) donne le plus beau résultat. Sur iPhone, appuie longuement sur la personne dans Photos puis « Copier » ou « Partager ».'
        : G.cutout ? '✓ Photo détourée : la personne est placée devant le décor.' : 'Photo classique : elle se fond dans le haut de la carte. Règle le zoom et la position.';
    };
    const preview = () => {
      const rid = currentRarity();
      $('#ad-preview', f).innerHTML = rid ? `Rareté dans le jeu : ${rpill(rid)}` : '';
      draw();
    };
    ['input', 'change'].forEach(ev => f.addEventListener(ev, e => { if (!e.target.matches('input[type=file]')) preview(); }));
    $('#ad-mode', f).addEventListener('click', e => { const b = e.target.closest('button'); if (b) { mode = b.dataset.m; showMode(); } });
    const sliders = { zoom: '#g-zoom', x: '#g-x', y: '#g-y' };
    for (const [k, sel] of Object.entries(sliders)) $(sel, f).addEventListener('input', e => { G[k] = Number(e.target.value); draw(); });
    $('#g-reset', f).addEventListener('click', () => { G.zoom = 1; G.x = 0; G.y = 0; for (const [k, sel] of Object.entries(sliders)) $(sel, f).value = G[k]; draw(); });
    const takePhoto = async file => {
      if (!file) return;
      $('#gen-note', f).textContent = 'Préparation de la photo…';
      try {
        const p = await preparePhoto(file);
        G.photo = p.canvas; G.cutout = p.cutout; G.source = p.data;
        G.zoom = 1; G.x = 0; G.y = 0; for (const [k, sel] of Object.entries(sliders)) $(sel, f).value = G[k];
        note(); showMode();
      } catch (e) { $('#gen-note', f).textContent = e.message; }
    };
    $('#gen-file', f).addEventListener('change', e => takePhoto(e.target.files[0]));
    const stage = $('.forge-stage', f);
    stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('over'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('over'));
    stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('over'); takePhoto(e.dataTransfer.files[0]); });
    // Carte déjà générée : on recharge sa photo d'origine pour pouvoir la redessiner.
    if (c && c.gen && c.sourceUrl) loadUrl(c.sourceUrl).then(im => { G.photo = im; note(); showMode(); }).catch(() => { $('#gen-note', f).textContent = 'Photo d\'origine introuvable : choisis à nouveau la photo.'; });
    const take = async file => {
      if (!file) return;
      $('#ad-warn', f).textContent = 'Préparation de l\'image…';
      try {
        image = await prepareImage(file);
        $('#ad-prev', f).src = image.preview; $('#ad-prev', f).hidden = false; $('#ad-drop', f).classList.add('has');
        $('#ad-warn', f).textContent = image.warning;
      } catch (e) { image = null; $('#ad-warn', f).textContent = e.message; }
    };
    $('#ad-file', f).addEventListener('change', e => take(e.target.files[0]));
    const drop = $('#ad-drop', f);
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files[0]); });
    $('#ad-cancel', f).addEventListener('click', () => { if (c) { AD.edit = null; AD.tab = 'cards'; } viewAdmin(); });
    const del = $('#ad-delete', f);
    if (del) del.addEventListener('click', async () => {
      if (!del.dataset.confirm) {
        del.dataset.confirm = '1'; del.classList.add('btn-red');
        del.textContent = `Oui, supprimer ${c.name} définitivement`;
        setTimeout(() => { if (del.isConnected && del.dataset.confirm) { delete del.dataset.confirm; del.classList.remove('btn-red'); del.textContent = 'Supprimer'; } }, 6000);
        return;
      }
      del.disabled = true; del.textContent = 'Suppression…';
      try {
        const r = await api('/api/admin/cards/' + encodeURIComponent(c.id) + '/delete', { confirm: c.id });
        await loadCatalogue(); S.collection = null;
        toast(`${r.name} a été supprimée${r.playersAffected ? ` (retirée de ${r.playersAffected} collection${r.playersAffected > 1 ? 's' : ''})` : ''}.`, 'ok');
        AD.edit = null; AD.tab = 'cards'; viewAdmin();
      } catch (ex) { toast(ex.message, 'err'); del.disabled = false; }
    });
    note(); preview(); showMode();
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = $('#ad-err', f); err.textContent = '';
      const payload = {
        name: val('#f-name'), rating: Number(val('#f-rating')), position: val('#f-pos'),
        nation: val('#f-nat'), rarity: val('#f-rar'), active: $('#f-active', f).checked,
        stats: Object.fromEntries(STAT_KEYS.map(k => [k, Number(val('#s-' + k))])),
      };
      if (!payload.name.trim()) { err.textContent = 'Indique le nom.'; return; }
      if (STAT_KEYS.some(k => val('#s-' + k) === '') || !val('#f-rating')) { err.textContent = 'Remplis la note et les 6 statistiques.'; return; }
      const btn = $('button[type=submit]', f);
      if (mode === 'gen') {
        if (!G.photo) { err.textContent = 'Ajoute la photo de la personne.'; return; }
        btn.disabled = true; btn.textContent = 'Fabrication de la carte…';
        while (drawing) await new Promise(r => setTimeout(r, 50));
        await CardForge.render(canvas, { ...formInfo(), photo: G.photo, cutout: G.cutout, zoom: G.zoom, x: G.x, y: G.y });
        payload.image = { full: { data: await canvasB64(canvas, 0, 0, .9) }, thumb: { data: await canvasB64(canvas, 360, 540, .85) } };
        payload.gen = { zoom: G.zoom, x: G.x, y: G.y, cutout: G.cutout };
        if (G.source) payload.source = { data: G.source };
      } else {
        if (!c && !image) { err.textContent = 'Ajoute l\'image de la carte.'; return; }
        if (image) payload.image = { full: image.full, thumb: image.thumb };
      }
      btn.disabled = true; btn.textContent = 'Enregistrement…';
      try {
        await api(c ? '/api/admin/cards/' + encodeURIComponent(c.id) : '/api/admin/cards', payload);
        await loadCatalogue();
        toast(c ? `${payload.name} a été modifiée.` : `${payload.name} a été ajoutée au jeu ! 🎉`, 'ok');
        AD.edit = null;
        AD.tab = c ? 'cards' : 'form'; // après un ajout, le formulaire est prêt pour la carte suivante
        viewAdmin();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = c ? 'Enregistrer les modifications' : 'Ajouter la carte'; }
    });
  }

  async function adminTeam(body) {
    const d = await api('/api/admin/admins');
    body.innerHTML = `
      <div class="panel f-section">
        <p class="lead" style="margin:0 0 14px">Les admins peuvent ajouter et modifier des cartes, utiliser le générateur et régler les probabilités. Toi seul, en tant que propriétaire, peux nommer ou retirer des admins.</p>
        <form class="f-add" id="tm-add" novalidate style="padding:0;margin-bottom:14px">
          <label for="tm-user" class="sr-only">Pseudo du joueur</label>
          <div class="search">${I.user}<input class="input" id="tm-user" placeholder="Pseudo du joueur à nommer admin…" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
          <button class="btn btn-gold" type="submit">Nommer admin</button>
          <div class="form-error" id="tm-err" role="alert"></div>
        </form>
        <div class="f-list">${d.admins.map(a => `<div class="f-row ${a.owner ? 'admin-row' : ''}">${avatarOf({ username: a.username, isAdmin: true })}
          <div class="f-main"><b>${esc(a.username)} ${adminBadge}</b><span>${a.owner ? 'Propriétaire du jeu' : 'Admin'}</span></div>
          ${a.owner ? '' : `<div class="f-actions"><button class="btn btn-ghost btn-sm" data-revoke="${esc(a.username)}">Retirer</button></div>`}</div>`).join('')}</div>
      </div>`;
    $('#tm-add', body).addEventListener('submit', async e => {
      e.preventDefault();
      const u = $('#tm-user', body).value.trim(), err = $('#tm-err', body);
      err.textContent = '';
      if (!u) { err.textContent = 'Écris le pseudo du joueur.'; return; }
      try { const r = await api('/api/admin/admins', { username: u, admin: true }); toast(`${r.username} est maintenant admin.`, 'ok'); adminTeam(body); }
      catch (ex) { err.textContent = ex.message; }
    });
    body.onclick = async e => {
      const b = e.target.closest('[data-revoke]'); if (!b) return;
      if (!b.dataset.confirm) { b.dataset.confirm = '1'; b.textContent = 'Confirmer ?'; b.classList.add('btn-red'); return; }
      try { await api('/api/admin/admins', { username: b.dataset.revoke, admin: false }); toast(`${b.dataset.revoke} n'est plus admin.`, 'ok'); adminTeam(body); }
      catch (ex) { toast(ex.message, 'err'); }
    };
  }

  function adminOdds(body) {
    const d = AD.data;
    const counts = {};
    for (const c of d.cards) if (c.active) counts[c.rarity] = (counts[c.rarity] || 0) + 1;
    const ORIGINAL = { bronze: 40, argent: 25, bleu: 15, violet: 9, rouge: 6, or: 3, or_brillant: 1.5, ultra_brillant: .5 };
    body.innerHTML = `
      <div class="panel" style="padding:20px">
        <p class="lead" style="margin:0 0 16px">Chaque carte d'un booster est tirée en deux temps : d'abord la <b>rareté</b> selon ces poids, puis une carte au hasard dans cette rareté. Une rareté sans carte est ignorée et sa part redistribuée. Les pourcentages se mettent à jour pendant que tu tapes.</p>
        <div class="odds-table" id="od">
          <div class="od-h"><span>Rareté</span><span>Cartes</span><span>Poids</span><span>Chance par carte tirée</span><span>Chance d'une carte précise</span></div>
          ${d.rarities.map(r => `<div class="od-row r-${r.id}"><span>${rpill(r.id)}</span><span>${counts[r.id] || 0}</span>
            <span><input class="input" type="number" min="0" max="1000" step="0.1" data-w="${r.id}" value="${d.weights[r.id]}"></span>
            <span class="od-pct" data-p="${r.id}"></span><span class="od-pct muted" data-c="${r.id}"></span></div>`).join('')}
        </div>
        <div class="form-error" id="od-err"></div>
        <div class="af-actions">
          <button class="btn btn-gold" id="od-save">Enregistrer</button>
          <button class="btn btn-ghost" id="od-def">Valeurs conseillées</button>
          <button class="btn btn-ghost" id="od-orig">Table du cahier des charges</button>
        </div>
      </div>`;
    const calc = () => {
      const w = Object.fromEntries($$('[data-w]', body).map(i => [i.dataset.w, Math.max(0, Number(i.value) || 0)]));
      const tot = d.rarities.reduce((s, r) => s + (counts[r.id] ? w[r.id] : 0), 0);
      for (const r of d.rarities) {
        const pr = tot && counts[r.id] ? w[r.id] / tot : 0;
        $(`[data-p="${r.id}"]`, body).textContent = counts[r.id] ? (pr * 100).toFixed(2).replace('.', ',') + ' %' : 'aucune carte';
        $(`[data-c="${r.id}"]`, body).textContent = counts[r.id] ? (pr / counts[r.id] * 100).toFixed(2).replace('.', ',') + ' %' : '—';
      }
      return w;
    };
    body.addEventListener('input', calc);
    const fill = w => { for (const i of $$('[data-w]', body)) i.value = w[i.dataset.w]; calc(); };
    $('#od-def', body).addEventListener('click', () => fill(d.defaultWeights));
    $('#od-orig', body).addEventListener('click', () => fill(ORIGINAL));
    $('#od-save', body).addEventListener('click', async () => {
      $('#od-err', body).textContent = '';
      try { await api('/api/admin/weights', { weights: calc() }); await loadCatalogue(); toast('Probabilités enregistrées.', 'ok'); viewAdmin(); }
      catch (e) { $('#od-err', body).textContent = e.message; }
    });
    calc();
  }

  // =====================================================================
  // Routeur
  // =====================================================================
  const PROTECTED = new Set(['/booster', '/collection', '/profil', '/amis']);
  async function route() {
    const path = currentPath();
    $('#modal-root').innerHTML = '';
    renderChrome();
    if ((PROTECTED.has(path) || path.startsWith('/amis/')) && !S.user) { location.replace('#/connexion?next=' + encodeURIComponent(path)); return; }
    if ((path === '/connexion' || path === '/inscription') && S.user) { location.replace('#/'); return; }
    window.scrollTo(0, 0);
    try {
      switch (path) {
        case '/': viewHome(); break;
        case '/booster': viewBooster(); break;
        case '/collection': await viewCollection(); break;
        case '/catalogue': viewCatalogue(); break;
        case '/profil': await viewProfile(); break;
        case '/amis': await viewFriends(); break;
        case '/admin':
          if (!S.user) { location.replace('#/connexion?next=%2Fadmin'); return; }
          if (!S.user.isAdmin) { location.replace('#/'); return; }
          await viewAdmin(); break;
        case '/connexion': viewAuth('login'); break;
        case '/inscription': viewAuth('register'); break;
        default:
          if (path.startsWith('/amis/')) { await viewFriendCollection(decodeURIComponent(path.slice(6))); break; }
          location.replace('#/');
      }
    } catch (e) {
      if (e.status === 401) { S.user = null; setBoosters(null); location.replace('#/connexion?next=' + encodeURIComponent(path)); return; }
      app.innerHTML = `<div class="page"><div class="empty"><b>Oups</b>${esc(e.message)}<br><br><button class="btn btn-ghost" data-reload>Réessayer</button></div></div>`;
    }
  }
  window.addEventListener('hashchange', () => { if (!S.opening) route(); });
  setInterval(() => { if (S.user && !S.opening && document.visibilityState === 'visible') refreshPending(); }, 60_000);

  // =====================================================================
  // Effets (particules)
  // =====================================================================
  const FX = (() => {
    const cv = $('#fx'); const ctx = cv.getContext('2d');
    let parts = [], running = false, dpr = 1, last = 0;
    const resize = () => { dpr = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
    resize(); addEventListener('resize', resize);
    function loop(now) {
      const dt = Math.min(3, last ? (now - last) / 16.67 : 1); last = now;
      ctx.clearRect(0, 0, cv.width, cv.height);
      parts = parts.filter(p => p.life > 0);
      for (const p of parts) {
        p.life -= dt; p.vy += p.g * dt; const dr = Math.pow(p.drag, dt); p.vx *= dr; p.vy *= dr;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const a = Math.max(0, Math.min(1, p.life / p.fade));
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.save(); ctx.translate(p.x * dpr, p.y * dpr); ctx.rotate(p.rot);
        if (p.shape === 'rect') ctx.fillRect(-p.s * dpr, -p.s * .45 * dpr, p.s * 2 * dpr, p.s * .9 * dpr);
        else if (p.shape === 'spark') { ctx.fillRect(-p.s * 2.5 * dpr, -.6 * dpr, p.s * 5 * dpr, 1.2 * dpr); ctx.fillRect(-.6 * dpr, -p.s * 2.5 * dpr, 1.2 * dpr, p.s * 5 * dpr); }
        else { ctx.beginPath(); ctx.arc(0, 0, p.s * dpr, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (parts.length) requestAnimationFrame(loop); else { running = false; last = 0; ctx.clearRect(0, 0, cv.width, cv.height); }
    }
    function clear() { parts = []; ctx.clearRect(0, 0, cv.width, cv.height); }
    function add(list) { if (reduceMotion) return; parts.push(...list); if (!running) { running = true; requestAnimationFrame(loop); } }
    function burst(x, y, colors, { n = 60, speed = 9, g = .12, life = 70, size = 3, shape = 'dot', drag = .97 } = {}) {
      const list = [];
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = speed * (.3 + Math.random() * .9);
        list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (shape === 'rect' ? 4 : 0), g, drag, life: life * (.6 + Math.random() * .6), fade: 25,
          color: colors[i % colors.length], s: size * (.5 + Math.random()), rot: Math.random() * 6, vr: (Math.random() - .5) * .3,
          shape: shape === 'mix' ? ['dot', 'spark', 'rect'][i % 3] : shape });
      }
      add(list);
    }
    function rain(colors, n = 140) {
      const list = [];
      for (let i = 0; i < n; i++) list.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * .6, vx: (Math.random() - .5) * 2, vy: 2 + Math.random() * 3,
        g: .04, drag: .995, life: 260, fade: 60, color: colors[i % colors.length], s: 3 + Math.random() * 3, rot: Math.random() * 6, vr: (Math.random() - .5) * .25, shape: 'rect' });
      add(list);
    }
    return { burst, rain, clear };
  })();

  const PALETTE = {
    bronze: ['#f0b27a', '#d08a52', '#8a4f22'], argent: ['#ffffff', '#d9e1ea', '#9aa7b5'], bleu: ['#bfe6ff', '#3fb0ff', '#0b5fd0'],
    violet: ['#e6ccff', '#b06bff', '#6d24c9'], rouge: ['#ffd0d6', '#ff3048', '#b00b22'], or: ['#fff4c9', '#ffc83d', '#c48a00'],
    or_brillant: ['#ffffff', '#fff1b8', '#ffd24d', '#e0a000'], ultra_brillant: ['#ffffff', '#ffd6f5', '#bdf0ff', '#fff6a8', '#c9b8ff'],
  };

  // =====================================================================
  // Ouverture d'un booster
  // =====================================================================
  async function openBoosterFlow() {
    if (S.opening) return;
    if (!S.user) { location.hash = '#/connexion'; return; }
    if (!S.boosters || S.boosters.available < 1) { toast('Aucun booster disponible pour le moment.', 'err'); return; }
    S.opening = true;
    document.body.style.overflow = 'hidden';
    const ov = document.createElement('div');
    ov.className = 'opening mount';
    ov.innerHTML = `<div class="op-rays"></div><div class="op-flash"></div>
      <div class="op-stage"><div class="op-pack drop">${packSvg('')}</div></div>
      <div class="op-hint">Ouverture…</div>`;
    document.body.appendChild(ov);

    let skip = false;
    const sleep = ms => new Promise(r => { const t = setTimeout(r, skip ? 0 : ms); if (skip) { clearTimeout(t); r(); } });
    const waitTap = (el = ov) => new Promise(r => {
      if (skip) return r();
      const h = e => { if (e.target.closest('button')) return; el.removeEventListener('pointerup', h); r(); };
      el.addEventListener('pointerup', h);
      const iv = setInterval(() => { if (skip) { clearInterval(iv); el.removeEventListener('pointerup', h); r(); } }, 100);
    });
    const shake = () => { const st = $('.op-stage', ov); if (!st) return; st.classList.remove('shake'); void st.offsetWidth; st.classList.add('shake'); setTimeout(() => st.classList.remove('shake'), 520); };
    const hint = t => { const h = $('.op-hint', ov); if (h) { h.textContent = t; h.style.display = t ? '' : 'none'; } };

    let res;
    try {
      [res] = await Promise.all([api('/api/boosters/open', { requestKey: uuid() }), sleep(900)]);
    } catch (e) {
      ov.remove(); document.body.style.overflow = ''; S.opening = false;
      toast(e.message, 'err');
      if (e.status === 409 || e.status === 401) loadMe().catch(() => {});
      return;
    }
    setBoosters(res.boosters);
    if (S.collection) for (const c of res.cards) S.collection.set(c.cardId, c.quantity);

    const items = res.cards.map(x => ({ ...x, card: S.cardMap[x.cardId] })).filter(x => x.card);
    const seq = items.slice().sort((a, b) => rank(a.card) - rank(b.card) || a.card.rating - b.card.rating);
    const best = seq[seq.length - 1].card;
    const bestRank = rank(best);
    const hintColor = bestRank >= 5 ? best.rarity : 'or';
    ov.classList.add('r-' + hintColor);

    // Bouton « passer »
    const skipBtn = document.createElement('button');
    skipBtn.className = 'btn btn-ghost btn-sm op-skip';
    skipBtn.textContent = 'Tout révéler';
    skipBtn.addEventListener('click', () => { skip = true; });
    ov.appendChild(skipBtn);

    // 1) Le booster
    const pack = $('.op-pack', ov);
    hint('Touche le booster pour l\'ouvrir');
    await waitTap(pack.parentElement);
    hint('');
    pack.classList.remove('drop'); pack.classList.add('charge');
    if (bestRank >= 5) ov.classList.add('rays-on');
    await sleep(bestRank >= 6 ? 1500 : 1100);
    const pr = pack.getBoundingClientRect();
    pack.classList.add('torn');
    FX.burst(pr.left + pr.width / 2, pr.top + pr.height * .12, PALETTE[hintColor], { n: 70, speed: 10, shape: 'mix' });
    if (bestRank >= 6) shake();
    await sleep(550);
    pack.classList.add('gone');
    await sleep(450);
    ov.classList.remove('rays-on');

    // 2) Les cartes, une par une (la meilleure en dernier)
    const stage = $('.op-stage', ov);
    stage.innerHTML = '';
    const top = document.createElement('div');
    top.className = 'op-top';
    top.innerHTML = `<div class="op-progress">${seq.map(() => '<i></i>').join('')}</div>`;
    ov.appendChild(top);

    for (let i = 0; i < seq.length && !skip; i++) {
      const it = seq[i], c = it.card, rk = rank(c);
      ov.className = 'opening r-' + c.rarity;
      const card = document.createElement('div');
      card.className = `reveal-card enter r-${c.rarity}`;
      card.innerHTML = `<div class="rc-inner">
          <div class="rc-face rc-back">${cardBackSvg()}</div>
          <div class="rc-face rc-front"><img src="${img(c)}" alt="${esc(c.name)}"><div class="foil"></div></div>
        </div>
        <div class="reveal-meta"><div class="rm-name">${esc(c.name)}</div>
          <div class="rm-line"><span class="rpill r-${c.rarity}">${esc(rLabel(c.rarity))}</span><span class="tag">${c.rating} · ${esc(c.position)}</span>
          ${it.isNew ? '<span class="badge-new">NOUVELLE</span>' : `<span class="badge-dup">DOUBLON · ×${it.quantity}</span>`}</div></div>`;
      stage.innerHTML = '';
      stage.appendChild(card);
      // précharge l'image avant la révélation
      await Promise.race([new Promise(r => { const im = $('.rc-front img', card); if (im.complete) r(); else { im.onload = r; im.onerror = r; } }), sleep(2500)]);
      await sleep(rk >= 6 ? 500 : 380);
      if (skip) break;

      if (rk >= 6) {
        hint('');
        card.classList.add('suspense');
        ov.classList.add('rays-on');
        await sleep(rk >= 7 ? 1400 : 1100);
        if (rk >= 7 && !skip) {
          // Walkout : drapeau → poste → note
          card.style.opacity = '0';
          const wo = document.createElement('div');
          wo.className = 'walkout';
          wo.innerHTML = `<div class="wo-item">${flag(c.nation, 'flag-big')}<small>${esc((FLAGS[c.nation] || {}).name || '')}</small></div>
            <div class="wo-item"><span class="wo-pos">${esc(c.position)}</span><small>Poste</small></div>
            <div class="wo-item"><span class="wo-rate">${c.rating}</span><small>${esc(rLabel(c.rarity))}</small></div>`;
          ov.appendChild(wo);
          for (const el of $$('.wo-item', wo)) { if (skip) break; el.classList.add('show'); if (navigator.vibrate) navigator.vibrate(25); await sleep(1050); }
          wo.remove();
          card.style.opacity = '';
        }
        card.classList.remove('suspense');
      }

      // Retournement
      card.classList.remove('enter');
      card.classList.add('flipped');
      if (rk >= 7) card.classList.add('huge'); else if (rk >= 4) card.classList.add('big');
      const r = card.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const pal = PALETTE[c.rarity] || PALETTE.bronze;
      setTimeout(() => {
        if (rk >= 4) { const f = $('.op-flash', ov); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
        if (rk >= 6) {
          const sh = document.createElement('div'); sh.className = 'shock'; ov.appendChild(sh); setTimeout(() => sh.remove(), 1100);
          shake();
          FX.burst(cx, cy, pal, { n: rk >= 7 ? 220 : 140, speed: rk >= 7 ? 16 : 12, shape: 'mix', life: 110, size: 3.5 });
          if (rk >= 7) { FX.rain(pal, 180); if (navigator.vibrate) navigator.vibrate([60, 40, 120]); }
          const ban = document.createElement('div'); ban.className = 'rarity-banner'; ban.textContent = rLabel(c.rarity) + ' !';
          ov.appendChild(ban); setTimeout(() => ban.remove(), 2600);
        } else if (rk >= 4) {
          FX.burst(cx, cy, pal, { n: 80, speed: 9, shape: 'mix', life: 80 });
        } else {
          FX.burst(cx, cy, pal, { n: 30, speed: 6, life: 55, size: 2.5 });
        }
      }, rk >= 7 ? 650 : rk >= 4 ? 450 : 300);
      $$('.op-progress i', ov)[i].classList.add('done');
      $$('.op-progress i', ov)[i].style.setProperty('--rc', `var(--r-${c.rarity})`);

      await sleep(rk >= 7 ? 1500 : rk >= 4 ? 1000 : 700);
      if (skip) break;
      hint(i < seq.length - 1 ? 'Touche pour la carte suivante' : 'Touche pour voir le résumé');
      await waitTap();
      hint('');
      card.style.transition = 'transform .35s ease-in, opacity .35s';
      card.style.transform = 'translateX(-60vw) rotate(-14deg)';
      card.style.opacity = '0';
      await sleep(300);
    }

    // 3) Résumé
    skipBtn.remove(); top.remove(); hint('');
    $$('.walkout, .rarity-banner', ov).forEach(x => x.remove());
    ov.className = 'opening';
    const newCount = items.filter(x => x.isNew).length;
    const left = S.boosters.available;
    stage.innerHTML = `<div class="summary">
        <div class="eyebrow">Booster ouvert</div>
        <h2 class="title">Ton <span class="gold">butin</span></h2>
        <p class="sum-line">${newCount ? `${newCount} nouvelle${newCount > 1 ? 's' : ''} carte${newCount > 1 ? 's' : ''}` : 'Que des doublons cette fois'} · ${items.length - newCount} doublon${items.length - newCount > 1 ? 's' : ''}</p>
        <div class="summary-grid">${items.slice().sort((a, b) => rank(b.card) - rank(a.card) || b.card.rating - a.card.rating).map((x, i) =>
          tile(x.card, { i, qty: x.quantity, extra: `<span class="tile-flags">${x.isNew ? '<span class="badge-new">NOUVELLE</span>' : '<span class="badge-dup">DOUBLON</span>'}</span>` })).join('')}</div>
      </div>`;
    const actions = document.createElement('div');
    actions.className = 'op-actions';
    actions.innerHTML = `
      ${left ? `<button class="btn btn-gold" data-a="again">Ouvrir un autre (${left})</button>` : `<span class="btn btn-ghost" style="pointer-events:none">${I.clock}&nbsp;<span data-timer></span></span>`}
      <button class="btn btn-ghost" data-a="coll">Ma collection</button>
      <button class="btn btn-ghost" data-a="home">Accueil</button>`;
    ov.appendChild(actions);
    tick();
    bindTiles(stage);
    if (bestRank >= 6) FX.burst(innerWidth / 2, innerHeight * .35, PALETTE[best.rarity], { n: 90, speed: 11, shape: 'mix' });

    const close = () => { FX.clear(); ov.remove(); document.body.style.overflow = ''; S.opening = false; };
    actions.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      close();
      if (a.dataset.a === 'again') { route(); openBoosterFlow(); }
      else if (a.dataset.a === 'coll') { if (currentPath() === '/collection') route(); else location.hash = '#/collection'; }
      else { if (currentPath() === '/') route(); else location.hash = '#/'; }
    });
  }

  // =====================================================================
  // Démarrage
  // =====================================================================
  document.addEventListener('click', e => { if (e.target.closest('[data-reload]')) location.reload(); });
  (async function boot() {
    app.innerHTML = '<div class="loader"><i></i></div>';
    try {
      await Promise.all([loadCatalogue(), loadMe()]);
    } catch (e) {
      app.innerHTML = `<div class="page"><div class="empty"><b>Le serveur se réveille…</b>Réessaie dans quelques secondes.<br><br><button class="btn btn-gold" data-reload>Recharger</button></div></div>`;
      return;
    }
    route();
  })();
})();
