/* CHAUBET ULTIMATE — générateur de cartes (dessin dans le navigateur, sur un canvas 800 × 1200). */
'use strict';
(() => {
  const W = 800, H = 1200;
  const STAT_KEYS = ['VIT', 'OAT', 'CUIS', 'CONT', 'PC', 'PLG'];

  // Couleurs par rareté : c1 = couleur principale, c2 = teinte sombre, c3 = reflet clair.
  const PALETTES = {
    bronze:         { c1: '#e39a5c', c2: '#3d1c08', c3: '#ffd9b3', name: ['#fff3e6', '#f0b27a', '#9a5626'] },
    argent:         { c1: '#dfe7f0', c2: '#2e3640', c3: '#ffffff', name: ['#ffffff', '#dfe7f0', '#8592a3'] },
    bleu:           { c1: '#3fb0ff', c2: '#04245a', c3: '#cdeeff', name: ['#ffffff', '#9fd8ff', '#2a86e0'] },
    violet:         { c1: '#b26dff', c2: '#280a55', c3: '#ecdcff', name: ['#ffffff', '#d7b5ff', '#8a3df0'] },
    rouge:          { c1: '#ff2e48', c2: '#4d0410', c3: '#ffd2d8', name: ['#ffffff', '#ffb3bd', '#e0142f'] },
    or:             { c1: '#ffc23a', c2: '#3f2900', c3: '#fff1b8', name: ['#fffbe8', '#ffd46b', '#c78a12'] },
    or_brillant:    { c1: '#ffd75e', c2: '#5a3d00', c3: '#fffbe6', name: ['#ffffff', '#ffe58a', '#e0a000'], sparkle: 2 },
    ultra_brillant: { c1: '#9fe7ff', c2: '#1d0d4a', c3: '#ffffff', name: ['#ffffff', '#c9f3ff', '#b28cff'], sparkle: 3, rainbow: true },
  };

  // Écusson (même forme que le dos des cartes), coordonnées 200 × 300 agrandies à la taille de la carte.
  const SHIELD = 'M16 30Q16 22 24 21L74 13Q88 11 94 5L100 1L106 5Q112 11 126 13L176 21Q184 22 184 30L184 248Q184 260 174 266L108 295Q100 299 92 295L26 266Q16 260 16 248Z';
  const CROWN = 'M3 12 17 25 32 2 47 25 61 12 55 38H9Z';

  function rng(seedStr) {
    let h = 1779033703 ^ seedStr.length;
    for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }

  function shieldPath(inset = 0) {
    const p = new Path2D();
    const m = new DOMMatrix().translateSelf(W / 2, 600).scaleSelf(4 * (1 - inset / 340), 3.85 * (1 - inset / 580)).translateSelf(-100, -150);
    p.addPath(new Path2D(SHIELD), m);
    return p;
  }

  function crownPath(x, y, w) {
    const p = new Path2D();
    const s = w / 64;
    const m = new DOMMatrix().translateSelf(x, y).scaleSelf(s, s);
    p.addPath(new Path2D(CROWN), m);
    const r = new Path2D(); r.rect(9, 41, 46, 7);
    p.addPath(r, m);
    return p;
  }

  function goldGrad(ctx, y0, y1) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#fff3c4'); g.addColorStop(.45, '#f4c34d'); g.addColorStop(.8, '#a8710f'); g.addColorStop(1, '#f7d77a');
    return g;
  }

  function rainbow(ctx, x0, y0, x1, y1) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    ['#ffffff', '#ff9ad5', '#9fe7ff', '#fff6a8', '#c9a8ff', '#9fffd2', '#ffffff'].forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
    return g;
  }

  function star(ctx, x, y, r, color, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.shadowColor = color; ctx.shadowBlur = r * 3;
    ctx.beginPath();
    ctx.moveTo(x, y - r * 2.6); ctx.quadraticCurveTo(x, y, x + r * 2.6, y); ctx.quadraticCurveTo(x, y, x, y + r * 2.6); ctx.quadraticCurveTo(x, y, x - r * 2.6, y); ctx.quadraticCurveTo(x, y, x, y - r * 2.6);
    ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r * .55, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
  }

  function shards(ctx, rand, color, n, alpha, area) {
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 1.2;
    for (let i = 0; i < n; i++) {
      const x = area.x + rand() * area.w, y = area.y + rand() * area.h;
      const pts = 3 + Math.floor(rand() * 3), size = 30 + rand() * 120;
      ctx.globalAlpha = alpha * (.4 + rand() * .6);
      ctx.beginPath();
      for (let k = 0; k < pts; k++) {
        const a = rand() * Math.PI * 2, d = size * (.4 + rand() * .6);
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
        k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath(); ctx.stroke();
      if (rand() < .35) { ctx.globalAlpha *= .25; ctx.fillStyle = color; ctx.fill(); }
    }
    ctx.restore();
  }

  // Texte avec dégradé vertical, contour sombre et halo.
  function bigText(ctx, text, x, y, size, pal, { align = 'left', maxW = Infinity, glow = 24, font = 'Anton' } = {}) {
    let s = size;
    ctx.font = `${s}px ${font}, Impact, sans-serif`;
    while (ctx.measureText(text).width > maxW && s > 20) { s -= 2; ctx.font = `${s}px ${font}, Impact, sans-serif`; }
    ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    const g = ctx.createLinearGradient(0, y - s * .9, 0, y);
    g.addColorStop(0, pal.name[0]); g.addColorStop(.48, pal.name[1]); g.addColorStop(1, pal.name[2]);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.shadowColor = pal.c1; ctx.shadowBlur = glow;
    ctx.strokeStyle = 'rgba(10,4,6,.9)'; ctx.lineWidth = Math.max(4, s * .07);
    ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = g; ctx.fillText(text, x, y);
    // reflet
    ctx.globalCompositeOperation = 'source-atop';
    ctx.restore();
    return s;
  }

  async function svgImage(svg, w, h) {
    if (!svg) return null;
    const sized = svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" preserveAspectRatio="none" `)
      .replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, 'xmlns="http://www.w3.org/2000/svg"');
    return new Promise(res => {
      const im = new Image();
      im.onload = () => res(im); im.onerror = () => res(null);
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized);
    });
  }

  /** L'image a-t-elle de la transparence (photo détourée) ? */
  function hasTransparency(img) {
    const c = document.createElement('canvas');
    const s = 96; c.width = s; c.height = s;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, s, s);
    const d = x.getImageData(0, 0, s, s).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 200) clear++;
    return clear > s * s * .04;
  }

  let fontsReady = null;
  function ensureFonts() {
    if (!fontsReady) fontsReady = Promise.all(['120px Anton', '800 30px Inter'].map(f => document.fonts.load(f).catch(() => {})));
    return fontsReady;
  }

  /**
   * Dessine une carte.
   * o = { photo, cutout, zoom, x, y, name, rating, position, rarity, stats, flagSvg }
   */
  async function render(canvas, o) {
    await ensureFonts();
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const pal = PALETTES[o.rarity] || PALETTES.bronze;
    const rand = rng(String(o.name) + o.rarity + o.rating);
    const shield = shieldPath(0);

    // 1) Fond extérieur
    ctx.fillStyle = '#050306'; ctx.fillRect(0, 0, W, H);
    let g = ctx.createRadialGradient(W / 2, 520, 40, W / 2, 520, 760);
    g.addColorStop(0, pal.c1); g.addColorStop(.35, pal.c2); g.addColorStop(1, '#030204');
    ctx.globalAlpha = .9; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    // rayons
    ctx.save(); ctx.translate(W / 2, 520);
    for (let i = 0; i < 28; i++) {
      ctx.rotate(Math.PI * 2 / 28);
      ctx.globalAlpha = .05 + rand() * .07;
      ctx.fillStyle = pal.c3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-14, -900); ctx.lineTo(14, -900); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    shards(ctx, rand, pal.c3, 26, .35, { x: 0, y: 0, w: W, h: H });
    // points lumineux en haut et en bas (projecteurs)
    for (let i = 0; i < 26; i++) star(ctx, rand() * W, rand() < .5 ? rand() * 120 : H - rand() * 90, 1.5 + rand() * 3, pal.c3, .5 + rand() * .5);

    // 2) Intérieur de l'écusson
    ctx.save();
    ctx.clip(shield);
    g = ctx.createLinearGradient(0, 30, 0, H);
    g.addColorStop(0, pal.c2); g.addColorStop(.55, '#0a0508'); g.addColorStop(1, '#050306');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    g = ctx.createRadialGradient(470, 360, 20, 470, 360, 520);
    g.addColorStop(0, pal.c1); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = .55; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    shards(ctx, rand, pal.c1, 60, .55, { x: 40, y: 20, w: W - 80, h: 820 });
    shards(ctx, rand, pal.c3, 30, .3, { x: 40, y: 20, w: W - 80, h: 820 });
    // éclairs
    ctx.strokeStyle = pal.c3; ctx.lineWidth = 1.6; ctx.shadowColor = pal.c1; ctx.shadowBlur = 12;
    for (let k = 0; k < 6; k++) {
      ctx.globalAlpha = .35 + rand() * .3;
      let x = 80 + rand() * 640, y = 60 + rand() * 600;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 7; s++) { x += (rand() - .5) * 90; y += 20 + rand() * 40; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;

    // 3) Photo
    if (o.photo) {
      const zoom = o.zoom || 1, ox = o.x || 0, oy = o.y || 0;
      const iw = o.photo.width, ih = o.photo.height;
      if (o.cutout) {
        // Personne détourée : posée devant le décor, à droite, comme sur les cartes d'origine.
        const hgt = 760 * zoom, wid = hgt * iw / ih;
        const dx = 470 - wid / 2 + ox * 260, dy = 905 - hgt + oy * 260;
        ctx.save();
        ctx.shadowColor = pal.c1; ctx.shadowBlur = 50;
        ctx.drawImage(o.photo, dx, dy, wid, hgt);
        ctx.shadowBlur = 0;
        ctx.drawImage(o.photo, dx, dy, wid, hgt);
        ctx.restore();
      } else {
        // Photo classique : elle remplit le haut de la carte puis se fond dans le décor.
        const areaX = 40, areaY = 20, areaW = W - 80, areaH = 820;
        const scale = Math.max(areaW / iw, areaH / ih) * zoom;
        const dw = iw * scale, dh = ih * scale;
        const dx = areaX + (areaW - dw) / 2 + ox * dw * .35, dy = areaY + (areaH - dh) / 2 + oy * dh * .35;
        const layer = document.createElement('canvas'); layer.width = W; layer.height = H;
        const lc = layer.getContext('2d');
        lc.drawImage(o.photo, dx, dy, dw, dh);
        lc.globalCompositeOperation = 'destination-in';
        let m = lc.createLinearGradient(0, 560, 0, 830); m.addColorStop(0, '#000'); m.addColorStop(1, 'rgba(0,0,0,0)');
        lc.fillStyle = m; lc.fillRect(0, 0, W, H);
        m = lc.createLinearGradient(40, 0, 300, 0); m.addColorStop(0, 'rgba(0,0,0,.15)'); m.addColorStop(1, '#000');
        lc.fillStyle = m; lc.fillRect(0, 0, W, H);
        ctx.drawImage(layer, 0, 0);
        // teinte de la rareté sur les bords
        g = ctx.createRadialGradient(470, 380, 200, 470, 380, 620);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, pal.c2);
        ctx.globalAlpha = .55; ctx.fillStyle = g; ctx.fillRect(0, 0, W, 840); ctx.globalAlpha = 1;
      }
    }
    // assombrit le côté gauche (lisibilité de la note) et le bas (nom, stats)
    g = ctx.createLinearGradient(40, 0, 340, 0); g.addColorStop(0, 'rgba(5,2,4,.55)'); g.addColorStop(1, 'rgba(5,2,4,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 60, W, 620);
    g = ctx.createLinearGradient(0, 700, 0, 900); g.addColorStop(0, 'rgba(5,2,4,0)'); g.addColorStop(1, 'rgba(5,2,4,.92)');
    ctx.fillStyle = g; ctx.fillRect(0, 700, W, 500);
    ctx.restore();

    // 4) Cadre (bande métallique + filets)
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.shadowColor = pal.c1; ctx.shadowBlur = 40;
    ctx.strokeStyle = pal.c1; ctx.lineWidth = 10; ctx.stroke(shield);
    ctx.shadowBlur = 0;
    g = pal.rainbow ? rainbow(ctx, 0, 0, W, H) : (() => {
      const lg = ctx.createLinearGradient(0, 0, W, H);
      lg.addColorStop(0, pal.c3); lg.addColorStop(.3, pal.c1); lg.addColorStop(.5, '#ffffff'); lg.addColorStop(.7, pal.c1); lg.addColorStop(1, pal.c3);
      return lg;
    })();
    ctx.strokeStyle = g; ctx.lineWidth = 14; ctx.stroke(shield);
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 3; ctx.stroke(shieldPath(16));
    ctx.strokeStyle = pal.c3; ctx.globalAlpha = .9; ctx.lineWidth = 2; ctx.stroke(shieldPath(22));
    ctx.restore();
    // facettes de cristal le long des bords
    ctx.save();
    for (let i = 0; i < 46; i++) {
      const side = i % 2 ? 1 : -1;
      const y = 140 + (i >> 1) * 40 + rand() * 10;
      if (y > 1000) break;
      const x = side < 0 ? 64 : 736;
      ctx.globalAlpha = .55 + rand() * .45;
      ctx.fillStyle = rand() < .5 ? pal.c3 : pal.c1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + side * -18, y + 18); ctx.lineTo(x, y + 36); ctx.lineTo(x + side * 14, y + 18); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // 5) Note, poste, drapeau, écusson
    bigText(ctx, String(o.rating || ''), 100, 272, 168, pal, { glow: 30 });
    bigText(ctx, String(o.position || '').toUpperCase(), 104, 352, 70, pal, { maxW: 200, glow: 18 });
    const flag = await svgImage(o.flagSvg, 150, 100);
    if (flag) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 14;
      ctx.drawImage(flag, 100, 384, 150, 100);
      ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.strokeRect(100, 384, 150, 100);
      ctx.restore();
    }
    // écusson CHAUBET (couronne)
    ctx.save();
    const bx = 110, by = flag ? 504 : 390, bw = 130, bh = 150;
    const badge = new Path2D();
    badge.moveTo(bx, by + 12); badge.quadraticCurveTo(bx, by, bx + 12, by); badge.lineTo(bx + bw - 12, by); badge.quadraticCurveTo(bx + bw, by, bx + bw, by + 12);
    badge.lineTo(bx + bw, by + bh * .6); badge.quadraticCurveTo(bx + bw, by + bh * .82, bx + bw / 2, by + bh); badge.quadraticCurveTo(bx, by + bh * .82, bx, by + bh * .6); badge.closePath();
    ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#0b0809'; ctx.fill(badge); ctx.shadowBlur = 0;
    ctx.strokeStyle = goldGrad(ctx, by, by + bh); ctx.lineWidth = 6; ctx.stroke(badge);
    ctx.fillStyle = goldGrad(ctx, by + 30, by + 100);
    ctx.shadowColor = 'rgba(255,200,80,.8)'; ctx.shadowBlur = 14;
    ctx.fill(crownPath(bx + 23, by + 34, 84));
    ctx.restore();

    // 6) Nom, couronne, séparateur, statistiques
    const name = String(o.name || '').toUpperCase();
    // petite couronne au-dessus du nom
    ctx.save(); ctx.fillStyle = pal.c3; ctx.shadowColor = pal.c1; ctx.shadowBlur = 16; ctx.globalAlpha = .95;
    ctx.fill(crownPath(W / 2 - 26, 708, 52)); ctx.restore();
    bigText(ctx, name, W / 2, 862, 132, pal, { align: 'center', maxW: 600, glow: 30 });
    // séparateur
    ctx.save();
    g = ctx.createLinearGradient(110, 0, 690, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.5, pal.c3); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(110, 888, 580, 3);
    ctx.shadowColor = pal.c1; ctx.shadowBlur = 10; ctx.fillStyle = pal.c1;
    ctx.beginPath(); ctx.moveTo(W / 2, 878); ctx.lineTo(W / 2 + 10, 889.5); ctx.lineTo(W / 2, 901); ctx.lineTo(W / 2 - 10, 889.5); ctx.closePath(); ctx.fill();
    ctx.restore();
    // stats
    const colW = 96, x0 = W / 2 - colW * 3;
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const cx = x0 + colW * i + colW / 2;
      if (i) { ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x0 + colW * i - 1, 912, 2, 112); }
      ctx.font = '800 27px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#f3ecec'; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 6;
      ctx.fillText(STAT_KEYS[i], cx, 948);
      ctx.shadowBlur = 0;
      const v = o.stats && o.stats[STAT_KEYS[i]];
      bigText(ctx, v == null || v === '' ? '–' : String(v), cx, 1020, 64, pal, { align: 'center', glow: 12 });
    }
    ctx.restore();
    // couronne dorée en bas (à la place d'un logo)
    ctx.save(); ctx.fillStyle = goldGrad(ctx, 1046, 1100); ctx.shadowColor = 'rgba(255,200,80,.85)'; ctx.shadowBlur = 18;
    ctx.fill(crownPath(W / 2 - 40, 1050, 80)); ctx.restore();

    // 7) Éclats pour les grandes raretés
    const extra = pal.sparkle || 0;
    for (let i = 0; i < 14 + extra * 14; i++) {
      const edge = rand() < .7;
      const x = edge ? (rand() < .5 ? 50 + rand() * 40 : 710 + rand() * 40) : 80 + rand() * 640;
      const y = 60 + rand() * 1060;
      star(ctx, x, y, 1.6 + rand() * (2 + extra * 1.4), i % 3 ? pal.c3 : '#ffffff', .6 + rand() * .4);
    }
    if (pal.rainbow) {
      ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = .28;
      ctx.fillStyle = rainbow(ctx, 0, 0, W, H); ctx.fill(shield); ctx.restore();
    }
    return canvas;
  }

  window.CardForge = { render, hasTransparency, PALETTES, W, H };
})();
