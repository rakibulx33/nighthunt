// Characters, drawn once into small canvases (an atlas) and then stamped with drawImage.
// Every pose is drawn facing +x, seen from above. Walk cycles have 12 frames; rotation is applied when stamping.
const N = 12;
const DIM = { s: { SZ: 84, K: 2.2 }, h: { SZ: 150, K: 2 } }; // canvas size and pixels per world unit; the hunter's rifle and coat need more room
const cache = new Map();
const mk = (z) => { const c = document.createElement('canvas'); c.width = c.height = z; return c; };
const rgb = (hex, k = 1) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
const RIM = 'rgba(214,224,236,.7)';

function blob(c, x, y, rx, ry, fill, stroke, lw = 1, rot = 0) {
  c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
function limb(c, x0, y0, x1, y1, w, col) { c.lineCap = 'round'; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }

function survivor(c, st, ph, col) {
  const run = st === 'run', still = st === 'idle', amp = still ? 0 : run ? 1.5 : 1, sw = Math.sin(ph) * amp, sw2 = -sw;
  const coat = '#2c3138', coatHi = '#454d57', skin = '#cdbca6';
  c.fillStyle = 'rgba(0,0,0,.4)'; blob(c, 1, 2, 12.5, 9.5, 'rgba(0,0,0,.38)');
  if (st === 'down') {
    // prone, reaching forward, dragging the legs
    const crawl = Math.sin(ph * 0.8);
    limb(c, -4, -2, -17 + crawl * 2, -3, 3.6, '#1b1d20'); limb(c, -4, 2, -17 - crawl * 2, 3, 3.6, '#1b1d20');
    blob(c, -1, 0, 9.5, 6.2, coat, RIM, 1.1); blob(c, -1, 0, 5, 3.5, coatHi);
    limb(c, 4, -4.5, 13 + crawl * 3, -4 - crawl, 3.2, coat); limb(c, 4, 4.5, 13 - crawl * 3, 4 + crawl, 3.2, coat); blob(c, 14 + crawl * 3, -4 - crawl, 1.7, 1.7, skin); blob(c, 14 - crawl * 3, 4 + crawl, 1.7, 1.7, skin);
    blob(c, 8, 0, 4.4, 4.2, '#23272c', RIM, 0.8); blob(c, 10, 0, 2.5, 2.8, skin);
    c.strokeStyle = col; c.lineWidth = 1.6; c.beginPath(); c.moveTo(3.4, -4.6); c.lineTo(3.4, 4.6); c.stroke();
    return;
  }
  if (st === 'repair') {
    limb(c, -3, -3, -9, -4, 3.6, '#1b1d20'); limb(c, -3, 3, -9, 4, 3.6, '#1b1d20');
    blob(c, -1, 0, 7.5, 10, coat, RIM, 1.1); blob(c, -2, 0, 4, 6, coatHi);
    blob(c, -9, 0, 3.6, 5.6, '#232830', null); // pack
    limb(c, 3, -7, 12, -2.4, 3.2, coat); limb(c, 3, 7, 12, 2.4, 3.2, coat); blob(c, 13, -2, 1.7, 1.7, skin); blob(c, 13, 2, 1.7, 1.7, skin);
    limb(c, 13, 0, 17, 0, 1.6, '#aab0b6'); // tool
    c.strokeStyle = col; c.lineWidth = 1.8; c.beginPath(); c.moveTo(2.2, -8.4); c.lineTo(2.2, 8.4); c.stroke();
    blob(c, 5, 0, 5.2, 5.2, '#23272c', RIM, 0.8); blob(c, 7.5, 0, 3.3, 3.6, skin);
    return;
  }
  // legs / feet
  const reach = run ? 7 : 5;
  blob(c, sw * reach, -3.6, 4.4, 2.5, '#1a1b1e'); blob(c, sw2 * reach, 3.6, 4.4, 2.5, '#1a1b1e');
  // pack
  blob(c, -8.8, 0, 4.2, 6.2, '#232830', 'rgba(0,0,0,.5)', 0.8); c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-6, -6); c.lineTo(-1, -3.4); c.moveTo(-6, 6); c.lineTo(-1, 3.4); c.stroke();
  // arms
  const lean = run ? 1.5 : 0;
  limb(c, 0, -7.4, 2.5 + sw2 * 5 + lean, -9.6, 3.1, coat); limb(c, 0, 7.4, 2.5 + sw * 5 + lean, 9.6, 3.1, coat);
  blob(c, 3.4 + sw2 * 5 + lean, -9.8, 1.6, 1.6, skin); blob(c, 3.4 + sw * 5 + lean, 9.8, 1.6, 1.6, skin);
  // torso
  blob(c, 0, 0, 7.4, 10.2, coat, RIM, 1.2); blob(c, 0.6, -1.6, 4.4, 6, coatHi);
  c.strokeStyle = col; c.lineWidth = 1.9; c.beginPath(); c.moveTo(2.4, -8.8); c.quadraticCurveTo(4.4, 0, 2.4, 8.8); c.stroke(); // scarf, in the team colour
  // head: dark hood, a sliver of face
  blob(c, 2.6, 0, 5.8, 5.8, '#202429', RIM, 0.9); blob(c, 5.3, 0, 2.8, 3.4, skin); blob(c, 1.4, 0, 3.4, 4, '#171a1e');
}

function hunter(c, st, ph, col) {
  const amp = st === 'idle' ? 0 : 1, sw = Math.sin(ph) * amp, sw2 = -sw, coat = '#17181b', coatHi = '#26282d';
  c.fillStyle = 'rgba(0,0,0,.45)'; blob(c, 1, 3, 17, 12.5, 'rgba(0,0,0,.4)');
  if (st === 'ko') {
    blob(c, 0, 0, 15, 10, coat, 'rgba(180,190,205,.5)', 1.2); blob(c, 3, 0, 8, 6, coatHi); blob(c, 14, 3, 5.4, 5.2, '#121316', 'rgba(180,190,205,.5)', 1); blob(c, 12, 2, 3, 2.2, '#3a3a3e');
    limb(c, 2, 9, 12, 14, 3.4, coat); limb(c, -6, -9, -14, -13, 3.4, coat); limb(c, 8, -7, 20, -4, 2.4, '#34373c');
    return;
  }
  // coat tails, long and heavy
  c.fillStyle = coat; c.beginPath(); c.moveTo(-4, -12); c.lineTo(-19 - sw * 1.5, -8); c.lineTo(-22, 0); c.lineTo(-19 + sw * 1.5, 8); c.lineTo(-4, 12); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(160,170,185,.28)'; c.lineWidth = 0.9; c.stroke();
  // boots
  blob(c, sw * 6, -4.2, 5.4, 3, '#0d0e10'); blob(c, sw2 * 6, 4.2, 5.4, 3, '#0d0e10');
  // body
  blob(c, 0, 0, 9.4, 14, coat, 'rgba(190,200,214,.65)', 1.3); blob(c, 0.5, -2, 5.5, 8.5, coatHi);
  c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-5, 0); c.lineTo(8, 0); c.stroke(); // coat seam
  c.strokeStyle = rgb(col, 0.8); c.lineWidth = 1.2; c.beginPath(); c.moveTo(1, -13); c.lineTo(1, 13); c.stroke();
  // arms with the rifle
  const kick = st === 'shoot' ? -2.5 : 0;
  limb(c, 2, -10, 12 + kick, -2.4, 3.8, coat); limb(c, 2, 9, 11 + kick, 3.4, 3.8, coat);
  limb(c, -1 + kick, 4.2, 27 + kick, -0.6, 2.6, '#2a2c31'); limb(c, 14 + kick, 0.4, 28 + kick, -0.6, 1.6, '#8a8f96'); blob(c, 12 + kick, -2.4, 1.9, 1.9, '#9a8f84'); blob(c, 11 + kick, 3.4, 1.9, 1.9, '#9a8f84');
  if (st === 'shoot') { const q = c.createRadialGradient(31, -0.6, 0, 31, -0.6, 9); q.addColorStop(0, 'rgba(255,240,190,.95)'); q.addColorStop(1, 'rgba(255,200,120,0)'); c.fillStyle = q; c.fillRect(21, -10, 20, 20); }
  // lamp on the shoulder
  blob(c, 4, -12.6, 2.3, 2.3, '#fff2c8'); const g = c.createRadialGradient(4, -12.6, 0, 4, -12.6, 8); g.addColorStop(0, 'rgba(255,240,190,.55)'); g.addColorStop(1, 'rgba(255,240,190,0)'); c.fillStyle = g; c.fillRect(-6, -22, 20, 20);
  // wide-brimmed hat, face in shadow, two red eyes
  blob(c, 3, 0, 9.6, 9.2, '#0f1012', 'rgba(190,200,214,.6)', 1.1); blob(c, 3, 0, 5.4, 5.2, '#1c1d21'); blob(c, 9, 0, 3, 4, '#07080a');
  c.fillStyle = '#ff4a3c'; c.shadowColor = '#ff4a3c'; c.shadowBlur = 5; c.beginPath(); c.arc(10.8, -1.7, 0.95, 0, 7); c.arc(10.8, 1.7, 0.95, 0, 7); c.fill(); c.shadowBlur = 0;
}

export function sprite(kind, st, frame, col) {
  const key = `${kind}|${st}|${frame}|${col}`;
  let c = cache.get(key); if (c) return c;
  const { SZ, K } = DIM[kind]; c = mk(SZ); const g = c.getContext('2d'); g.translate(SZ / 2, SZ / 2); g.scale(K, K);
  (kind === 'h' ? hunter : survivor)(g, st, (frame / N) * Math.PI * 2, col);
  cache.set(key, c); return c;
}

// Cloaks: a short chain that trails behind each hunter, so the coat sways and drags.
const cloaks = new Map();
function cloakOf(id, x, y) {
  let k = cloaks.get(id); if (!k) { k = Array.from({ length: 6 }, () => ({ x, y })); cloaks.set(id, k); }
  return k;
}
export function dropCloaks() { cloaks.clear(); }

/**
 * e: { id, x, y, a, hunter, color(hex), phase, t, alpha, walk, down, snared, ko, repair, carry, run, shoot }
 */
export function drawChar(g, e) {
  const hunterE = e.hunter, st = e.ko ? 'ko' : e.down ? 'down' : e.repair && !hunterE ? 'repair' : e.shoot ? 'shoot' : e.run && !hunterE ? 'run' : e.walk || e.snared ? 'walk' : 'idle';
  const frame = ((Math.floor((e.phase * (hunterE ? 0.4 : 0.5)) / (Math.PI * 2) * N) % N) + N) % N, col = e.color;
  const spr = sprite(hunterE ? 'h' : 's', st, st === 'walk' || st === 'run' || st === 'down' ? frame : 0, col);
  const breathe = 1 + Math.sin(e.t * 2.1 + e.x) * (st === 'idle' ? 0.025 : 0.01), struggle = e.snared ? Math.sin(e.t * 22) * 0.12 : 0;
  g.save(); if (e.alpha !== undefined && e.alpha < 1) g.globalAlpha = Math.max(0, e.alpha);
  if (hunterE) { // the cloak, behind the body
    const ch = cloakOf(e.id ?? 0, e.x, e.y), bx = e.x - Math.cos(e.a) * 8, by = e.y - Math.sin(e.a) * 8;
    ch[0].x = bx; ch[0].y = by;
    for (let i = 1; i < ch.length; i++) { const p = ch[i - 1], q = ch[i], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, L = 5.5; q.x = p.x + (dx / d) * L + Math.sin(e.t * 3 + i) * 0.25; q.y = p.y + (dy / d) * L + Math.cos(e.t * 2.4 + i) * 0.25; }
    g.fillStyle = 'rgba(12,12,14,.92)'; g.beginPath();
    const nx = -Math.sin(e.a), ny = Math.cos(e.a);
    for (let i = 0; i < ch.length; i++) { const w = 11 - i * 1.7; g.lineTo(ch[i].x + nx * w, ch[i].y + ny * w); }
    for (let i = ch.length - 1; i >= 0; i--) { const w = 11 - i * 1.7; g.lineTo(ch[i].x - nx * w, ch[i].y - ny * w); }
    g.closePath(); g.fill(); g.strokeStyle = 'rgba(150,160,175,.22)'; g.lineWidth = 0.8; g.stroke();
  }
  g.translate(e.x, e.y); g.rotate(e.a + struggle); g.scale(breathe * (e.sneak ? 0.9 : 1), breathe * (e.sneak ? 0.9 : 1));
  const d = DIM[hunterE ? 'h' : 's']; g.drawImage(spr, -d.SZ / 2 / d.K, -d.SZ / 2 / d.K, d.SZ / d.K, d.SZ / d.K);
  if (e.carry && !hunterE) { g.fillStyle = '#5b4b36'; g.fillRect(9, -5, 9, 10); g.strokeStyle = '#241c12'; g.lineWidth = 1; g.strokeRect(9, -5, 9, 10); g.beginPath(); g.moveTo(9, -5); g.lineTo(18, 5); g.stroke(); }
  g.restore();
  if (e.snared) { g.save(); g.translate(e.x, e.y); g.strokeStyle = 'rgba(190,196,204,.8)'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 19, 0, 7); g.stroke(); g.fillStyle = 'rgba(190,196,204,.8)'; for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; g.beginPath(); g.moveTo(Math.cos(a - 0.14) * 19, Math.sin(a - 0.14) * 19); g.lineTo(Math.cos(a) * 12, Math.sin(a) * 12); g.lineTo(Math.cos(a + 0.14) * 19, Math.sin(a + 0.14) * 19); g.fill(); } g.restore(); }
}
