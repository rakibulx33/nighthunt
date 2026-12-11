import { TILE, T, solid } from '../shared/constants.js';
import { rng, tileAt } from '../shared/util.js';

// Paints a whole map once: `base` sits under the characters, `top` (leaves, canopies) over them.
const PAL = {
  forest: { grass: '#27382a', dirt: '#4a3d2c', wood: '#4d3a29', concrete: '#474b50', metal: '#3c4750', wall: '#3a2c22', wallTop: '#231a14' },
  hospital: { grass: '#2b3a2d', dirt: '#463c30', wood: '#4c4a44', concrete: '#4b5654', metal: '#3b4a55', wall: '#6d7b78', wallTop: '#2b3433' },
  school: { grass: '#293b2a', dirt: '#463c30', wood: '#57432c', concrete: '#4c4f55', metal: '#3c4750', wall: '#74664f', wallTop: '#332b20' },
  village: { grass: '#2c3b27', dirt: '#544632', wood: '#503c29', concrete: '#4a4d50', metal: '#3c4750', wall: '#5d4b3a', wallTop: '#2d231b' },
  factory: { grass: '#2b3a2d', dirt: '#463c30', wood: '#48423a', concrete: '#44474a', metal: '#3a4650', wall: '#66514a', wallTop: '#2a2321' },
  house: { grass: '#25352a', dirt: '#463c30', wood: '#4d3327', concrete: '#44464b', metal: '#3c4750', wall: '#593d44', wallTop: '#2a1c22' },
};
const FLOOR = { [T.GRASS]: 'grass', [T.DIRT]: 'dirt', [T.WOOD]: 'wood', [T.CONCRETE]: 'concrete', [T.METAL]: 'metal' };

export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
const lift = (hex, k) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

export function paintMap(m) {
  const P0 = PAL[m.id], LIT = 1.22; // lift the palette: it is only ever seen through darkness
  const base = canvas(m.w * TILE, m.h * TILE), top = canvas(m.w * TILE, m.h * TILE);
  const g = base.getContext('2d'), t2 = top.getContext('2d'), P = Object.fromEntries(Object.entries(P0).map(([k, v]) => [k, k === 'wallTop' ? v : lift(v, LIT)])), R = rng(m.seed ^ 0x55aa);
  const S = TILE;
  // Non-floor tiles borrow the most common floor around them.
  const under = (x, y) => {
    const t = tileAt(m, x, y); if (FLOOR[t]) return FLOOR[t];
    const n = {};
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const k = FLOOR[tileAt(m, x + i, y + j)]; if (k) n[k] = (n[k] || 0) + (Math.abs(i) + Math.abs(j) < 2 ? 4 : 1); }
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || 'grass';
  };
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const px = x * S, py = y * S, k = under(x, y);
    g.fillStyle = shade(P[k], 0.965 + R() * 0.07); g.fillRect(px, py, S, S);
    if (k === 'grass') {
      g.lineWidth = 1;
      for (let i = 0; i < 7; i++) { g.strokeStyle = shade(P.grass, 0.75 + R() * 0.75); const a = px + R() * S, b = py + R() * S; g.beginPath(); g.moveTo(a, b); g.lineTo(a + R() * 4 - 2, b - 3 - R() * 4); g.stroke(); }
    } else if (k === 'dirt') {
      for (let i = 0; i < 6; i++) { g.fillStyle = shade(P.dirt, 0.7 + R() * 0.6); g.fillRect(px + R() * S, py + R() * S, 1 + R() * 3, 1 + R() * 2); }
    } else if (k === 'wood') {
      for (let i = 0; i < 4; i++) { g.fillStyle = shade(P.wood, 0.86 + ((x * 7 + y * 13 + i * 5) % 9) * 0.03); g.fillRect(px, py + i * 8, S, 7); }
      g.fillStyle = 'rgba(0,0,0,.35)'; const o = ((y * 4) % 3) * 9; g.fillRect(px + o, py, 1, 8); g.fillRect(px + ((o + 17) % S), py + 16, 1, 8);
      for (let i = 1; i <= 4; i++) g.fillRect(px, py + i * 8 - 1, S, 1);
    } else if (k === 'metal') {
      g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, S - 1, S - 1);
      g.fillStyle = 'rgba(255,255,255,.1)'; for (const [a, b] of [[4, 4], [27, 4], [4, 27], [27, 27]]) g.fillRect(px + a, py + b, 2, 2);
      for (let i = 0; i < 3; i++) g.fillRect(px + 9 + i * 6, py + 14, 4, 2);
    } else {
      g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, S, S);
      for (let i = 0; i < 4; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},.05)`; g.fillRect(px + R() * S, py + R() * S, 3, 3); }
      if (R() < 0.07) { g.strokeStyle = 'rgba(0,0,0,.4)'; g.beginPath(); let a = px + R() * S, b = py + R() * S; g.moveTo(a, b); for (let i = 0; i < 4; i++) { a += R() * 14 - 7; b += R() * 14 - 7; g.lineTo(a, b); } g.stroke(); }
    }
    if (k !== 'grass' && R() < 0.012) { g.fillStyle = 'rgba(95,12,14,.5)'; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(px + 16 + R() * 26 - 13, py + 16 + R() * 26 - 13, 2 + R() * 6, 0, 7); g.fill(); } }
  }
  const outdoors = (x, y) => under(x, y) === 'grass' || under(x, y) === 'dirt';
  const box = (px, py, w, h, c, d = 6) => { g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(px + 2, py + 3, w, h); g.fillStyle = shade(c, 0.6); g.fillRect(px, py, w, h); g.fillStyle = c; g.fillRect(px, py, w, h - d); g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, w - 1, h - 1); };
  const blob = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };

  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const t = tileAt(m, x, y), px = x * S, py = y * S, cx = px + 16, cy = py + 16;
    if (t === T.WALL) {
      const below = tileAt(m, x, y + 1), face = below !== T.WALL && y < m.h - 1;
      g.fillStyle = P.wallTop; g.fillRect(px, py, S, S);
      g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(px, py, S, 2);
      if (face) {
        g.fillStyle = shade(P.wall, 0.5 + R() * 0.12); g.fillRect(px, py + 14, S, 18);
        g.fillStyle = 'rgba(0,0,0,.28)'; for (let i = 0; i < 3; i++) { g.fillRect(px, py + 19 + i * 6, S, 1); g.fillRect(px + ((i % 2) * 8 + 8), py + 14 + i * 6, 1, 6); g.fillRect(px + ((i % 2) * 8 + 24) % S, py + 14 + i * 6, 1, 6); }
        if (!solid(below)) { const s = g.createLinearGradient(0, py + S, 0, py + S + 12); s.addColorStop(0, 'rgba(0,0,0,.55)'); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(px, py + S, S, 12); }
      }
    } else if (t === T.TREE) {
      blob(g, cx + 4, cy + 6, 15, 'rgba(0,0,0,.4)'); blob(g, cx, cy, 9, '#3b2b1e'); blob(g, cx, cy, 5, '#4c3827');
      const c = ['#1c3022', '#21382a', '#1a2c25'][Math.floor(R() * 3)];
      if (R() < 0.18) { // dead tree
        t2.strokeStyle = '#3a2f26'; t2.lineCap = 'round';
        for (let i = 0; i < 6; i++) { const a = i + R(); t2.lineWidth = 3; t2.beginPath(); t2.moveTo(cx, cy); t2.lineTo(cx + Math.cos(a) * 15, cy + Math.sin(a) * 15); t2.lineWidth = 2; t2.lineTo(cx + Math.cos(a + 0.3) * 24, cy + Math.sin(a + 0.3) * 24); t2.stroke(); }
      } else {
        for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + R(); blob(t2, cx + Math.cos(a) * 12, cy + Math.sin(a) * 12, 9 + R() * 4, shade(c, 0.8 + R() * 0.35)); }
        blob(t2, cx - 2, cy - 3, 12, shade(c, 1.25)); for (let i = 0; i < 14; i++) blob(t2, cx + R() * 34 - 17, cy + R() * 34 - 19, 1.6, shade(c, 1.6));
      }
    } else if (t === T.BUSH) {
      blob(g, cx + 2, cy + 4, 15, 'rgba(0,0,0,.35)');
      if (outdoors(x, y)) {
        const c = '#2c4a2c';
        for (let i = 0; i < 8; i++) blob(t2, cx + R() * 26 - 13, cy + R() * 26 - 13, 7 + R() * 4, shade(c, 0.75 + R() * 0.45));
        for (let i = 0; i < 12; i++) blob(t2, cx + R() * 28 - 14, cy + R() * 28 - 14, 1.8, shade(c, 1.3 + R() * 0.5));
      } else if (m.id === 'hospital') { // hanging sheets
        t2.fillStyle = 'rgba(120,150,148,.9)'; t2.fillRect(px, py, S, S);
        for (let i = 0; i < 5; i++) { t2.fillStyle = `rgba(${R() < 0.5 ? '20,35,38' : '200,220,218'},.22)`; t2.fillRect(px + i * 6.4, py, 3, S); }
      } else { // rubble and debris
        for (let i = 0; i < 9; i++) { t2.save(); t2.translate(cx + R() * 22 - 11, cy + R() * 22 - 11); t2.rotate(R() * 6.28); t2.fillStyle = shade(['#5b5048', '#4a4540', '#63503c'][Math.floor(R() * 3)], 0.8 + R() * 0.5); t2.fillRect(-9, -4, 10 + R() * 9, 6 + R() * 5); t2.restore(); }
      }
    } else if (t === T.OBST) {
      if (outdoors(x, y)) {
        const line = tileAt(m, x - 1, y) === T.OBST || tileAt(m, x + 1, y) === T.OBST, col = tileAt(m, x, y - 1) === T.OBST || tileAt(m, x, y + 1) === T.OBST;
        if (m.id === 'village' && line) { box(px, py + 9, S, 4, '#5f4a35', 1); box(px, py + 19, S, 4, '#5f4a35', 1); box(px + 4, py + 4, 5, 24, '#6b543d', 2); box(px + 22, py + 4, 5, 24, '#6b543d', 2); } else if (m.id === 'village' && col) { box(px + 13, py, 5, S, '#5f4a35', 1); box(px + 9, py + 5, 13, 6, '#6b543d', 2); box(px + 9, py + 21, 13, 6, '#6b543d', 2); } else if (m.id === 'village' && under(x, y) === 'dirt') { blob(g, cx, cy, 15, '#57595c'); blob(g, cx, cy, 10, '#0a0d12'); } else { blob(g, cx + 2, cy + 4, 14, 'rgba(0,0,0,.4)'); blob(g, cx, cy, 13, '#4e5356'); blob(g, cx - 3, cy - 4, 8, '#62686b'); }
      } else if (m.id === 'factory') {
        box(px + 1, py + 1, 30, 30, '#4f5a4c', 5); g.fillStyle = '#b8952e'; g.globalAlpha = 0.35; g.fillRect(px + 4, py + 4, 24, 3); g.globalAlpha = 1; blob(g, cx, cy + 1, 5, '#333b34'); blob(g, cx, cy + 1, 2, '#78836f');
      } else if (m.id === 'hospital') { box(px + 3, py + 5, 26, 22, '#6c7c80', 5); g.fillStyle = '#39474a'; g.fillRect(px + 7, py + 9, 18, 2); g.fillRect(px + 7, py + 14, 18, 2); } else { box(px + 2, py + 4, 28, 24, m.id === 'school' ? '#80623f' : '#5b3e2c', 6); g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(px + 5, py + 7, 22, 2); if (R() < 0.4) { g.fillStyle = '#b5a98c'; g.fillRect(px + 9, py + 10, 8, 6); } }
    } else if (t === T.HIDE) {
      if (outdoors(x, y)) {
        if (m.id === 'village') { blob(g, cx + 2, cy + 4, 15, 'rgba(0,0,0,.4)'); blob(g, cx, cy, 15, '#7d6830'); for (let i = 0; i < 22; i++) { g.strokeStyle = shade('#8f7a3e', 0.7 + R() * 0.7); g.lineWidth = 1; const a = R() * 6.28, q = R() * 12; g.beginPath(); g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); g.lineTo(cx + Math.cos(a) * (q + 4), cy + Math.sin(a) * (q + 4)); g.stroke(); } } else { box(px + 1, py + 6, 30, 21, '#5d442e', 6); blob(g, px + 6, cy, 8, '#6d5238'); blob(g, px + 6, cy, 5.5, '#120d09'); }
      } else if (m.id === 'hospital' && (x + y) % 2) { box(px + 4, py + 1, 24, 30, '#8ea3a0', 4); g.fillStyle = '#c3d0cd'; g.fillRect(px + 7, py + 3, 18, 7); g.fillStyle = '#54706d'; g.fillRect(px + 5, py + 14, 22, 12); } else {
        const c = m.id === 'school' ? '#3f5f70' : m.id === 'house' || m.id === 'village' || m.id === 'forest' ? '#63432a' : '#4f6268';
        box(px + 3, py + 1, 26, 30, c, 6); g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(cx - 0.5, py + 2, 1.5, 23); for (let i = 0; i < 3; i++) { g.fillRect(px + 7, py + 5 + i * 3, 6, 1.4); g.fillRect(px + 19, py + 5 + i * 3, 6, 1.4); } g.fillStyle = '#c9b780'; g.fillRect(cx - 4, py + 15, 2, 4); g.fillRect(cx + 3, py + 15, 2, 4);
      }
    } else if (t === T.GLASS) {
      for (let i = 0; i < 14; i++) { const a = px + 3 + R() * 26, b = py + 3 + R() * 26; g.fillStyle = `rgba(190,225,235,${0.35 + R() * 0.5})`; g.beginPath(); g.moveTo(a, b); g.lineTo(a + R() * 6 - 2, b + R() * 4); g.lineTo(a + R() * 3, b + R() * 6); g.fill(); }
    }
  }
  limbo(base, top, m, R);
  return { base, top };
}

// ---------- the Limbo look ----------
// One black-and-white world: floors become a mist of greys, solid things become near-black silhouettes with a thin rim of light.
const LUT = (() => {
  const t = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) { const l = i / 255; t[i] = 255 * (l < 0.18 ? (l * l / 0.18) * 0.55 : Math.min(0.9, 0.1 + Math.pow((l - 0.18) / 0.3, 0.65) * 0.6)); }
  return t;
})();
function grey(c) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  for (let y0 = 0; y0 < h; y0 += 256) { // in strips, to keep memory use small
    const sh = Math.min(256, h - y0), im = g.getImageData(0, y0, w, sh), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const o = LUT[(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0];
      d[i] = Math.min(255, o * 1.04); d[i + 1] = o; d[i + 2] = o * 0.93;
    }
    g.putImageData(im, 0, y0);
  }
}
function limbo(base, top, m, R) {
  grey(base); grey(top);
  const g = base.getContext('2d'), S = TILE, solidAt = (x, y) => { const t = tileAt(m, x, y); return t === T.WALL || t === T.TREE || t === T.OBST || t === T.HIDE; };
  // Drifting mist over the ground: big soft pale and dark patches, so no two areas look alike.
  for (let i = 0; i < m.w * m.h / 40; i++) {
    const x = R() * base.width, y = R() * base.height, r = 50 + R() * 130, q = g.createRadialGradient(x, y, 0, x, y, r), pale = R() < 0.55;
    q.addColorStop(0, pale ? 'rgba(210,210,205,.09)' : 'rgba(0,0,0,.11)'); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Rim light where a silhouette meets open ground.
  g.lineCap = 'round';
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (!solidAt(x, y)) continue;
    const t = tileAt(m, x, y), px = x * S, py = y * S;
    g.strokeStyle = t === T.WALL ? 'rgba(215,215,210,.5)' : 'rgba(215,215,210,.3)'; g.lineWidth = t === T.WALL ? 2 : 1.5; g.beginPath();
    if (t === T.WALL) { if (!solidAt(x, y - 1)) { g.moveTo(px, py + 1); g.lineTo(px + S, py + 1); } } else {
      if (!solidAt(x, y - 1)) { g.moveTo(px + 3, py + 1); g.lineTo(px + S - 3, py + 1); }
      if (!solidAt(x - 1, y)) { g.moveTo(px + 1, py + 3); g.lineTo(px + 1, py + S - 3); }
    }
    g.stroke();
  }
}

/** A team colour washed out towards grey, so names stay readable without breaking the black-and-white look. */
export const pale = (hex, k = 0.55) => mixHex(hex, '#d4d4d0', k);
const mixHex = (hex, to, k) => { const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16), f = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k); return `rgb(${f(16)},${f(8)},${f(0)})`; };

/**
 * Top-down silhouette, facing +x before rotation: a black body with a thin rim of light and two pale eyes.
 * Teammates are told apart by a faint tint in the rim, not by costume.
 */
export function person(g, x, y, ang, o) {
  const { color, hunter, downed, phase = 0, alpha = 1, t = 0 } = o;
  const rim = mixHex(color || '#dddddd', '#d8d8d4', 0.6), K = hunter ? 1.22 : 1;
  g.save(); g.globalAlpha *= alpha; g.translate(x, y); g.rotate(ang);
  if (downed) {
    g.fillStyle = 'rgba(70,6,8,.7)'; g.beginPath(); g.ellipse(-1, 1, 19, 12, 0, 0, 7); g.fill();
    g.globalAlpha *= 0.55 + Math.sin(t * 4) * 0.2; g.fillStyle = rim; g.beginPath(); g.ellipse(-3, 0, 13.5, 8.5, 0, 0, 7); g.fill(); g.globalAlpha = alpha;
    g.fillStyle = '#050506'; g.beginPath(); g.ellipse(-3, 0, 12.5, 7.5, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(10, 0, 5.4, 0, 7); g.arc(7, 8.5, 2.8, 0, 7); g.arc(7, -8.5, 2.8, 0, 7); g.fill();
    g.restore(); return;
  }
  const sw = Math.sin(phase) * 6 * K, bob = Math.abs(Math.sin(phase)) * 0.8 + Math.sin(t * 2.2) * 0.35;
  g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.ellipse(1, 4, 11 * K, 12 * K, 0, 0, 7); g.fill();
  const blob = (fill, d) => { // the same shape twice: a pale rim, then the black body
    g.fillStyle = fill;
    g.beginPath(); g.ellipse(sw, 5.4 * K, 5.2 * K + d, 3.3 * K + d, 0, 0, 7); g.ellipse(-sw, -5.4 * K, 5.2 * K + d, 3.3 * K + d, 0, 0, 7); g.fill(); // feet
    g.beginPath(); g.ellipse(-1, 0, (7.6 + bob * 0.3) * K + d, 11.6 * K + d, 0, 0, 7); g.fill(); // torso
    g.beginPath(); g.ellipse(5.5 + sw * 0.35, 8.4 * K, 2.7 * K + d, 2.7 * K + d, 0, 0, 7); g.ellipse(5.5 - sw * 0.35, -8.4 * K, 2.7 * K + d, 2.7 * K + d, 0, 0, 7); g.fill(); // hands
    g.beginPath(); g.arc(1.8, 0, 5.6 * K + d, 0, 7); g.fill(); // head
  };
  g.globalAlpha *= 0.85; blob(rim, 1.1); g.globalAlpha = alpha;
  blob('#040405', 0);
  if (hunter) { // a long coat, a lamp, and cold red eyes
    g.fillStyle = '#040405'; g.fillRect(6, 4.5, 20, 3.2);
    const q = g.createRadialGradient(15, -9.5, 0, 15, -9.5, 15); q.addColorStop(0, 'rgba(255,248,215,.95)'); q.addColorStop(0.25, 'rgba(255,240,190,.4)'); q.addColorStop(1, 'rgba(255,230,170,0)');
    g.fillStyle = q; g.fillRect(0, -25, 30, 30); g.fillStyle = '#fff8e0'; g.beginPath(); g.arc(15, -9.5, 2.2, 0, 7); g.fill();
    g.fillStyle = '#ff3b30'; g.beginPath(); g.arc(7.4, 2.2, 1.3, 0, 7); g.arc(7.4, -2.2, 1.3, 0, 7); g.fill();
  } else {
    g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.arc(6.4, 0, 4.2, 0, 7); g.fill();
    g.fillStyle = '#f4f4ee'; g.beginPath(); g.arc(6.4, 1.9, 1.15, 0, 7); g.arc(6.4, -1.9, 1.15, 0, 7); g.fill();
  }
  g.restore();
}
