import { TILE, T, C, WEATHER, COLORS } from '../shared/constants.js';
import { castRay, clamp, tileAtPx } from '../shared/util.js';
import { paintMap, person } from './art.js';

const KIND = { step: ['footstep', '#d8d8d8'], run: ['running', '#ffd166'], rustle: ['rustling', '#8fd694'], door: ['door', '#d6a36a'], stone: ['clatter', '#b9c4cc'], glass: ['glass', '#9fe8ff'], shot: ['GUNSHOT', '#ff5a4f'], hide: ['creak', '#c79bff'], search: ['searching', '#ff9d8a'] };

export class View {
  constructor(cv) {
    this.cv = cv; this.g = cv.getContext('2d', { alpha: false });
    this.lc = document.createElement('canvas'); this.l = this.lc.getContext('2d');
    this.ripples = []; this.tracers = []; this.drops = []; this.throws = [];
    this.fog = this.makeFog();
    this.drop = Array.from({ length: 90 }, () => [Math.random(), Math.random(), 0.6 + Math.random() * 0.7]);
    this.resize();
  }
  makeFog() { // a soft patch that fades to nothing before its edge
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    for (let i = 0; i < 12; i++) { const an = i * 2.4, d = 8 * Math.sqrt(i) + 4, x = 128 + Math.cos(an) * d, y = 128 + Math.sin(an) * d, r = 60 + (i % 4) * 9, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(150,165,180,.05)'); q.addColorStop(1, 'rgba(150,165,180,0)'); g.fillStyle = q; g.fillRect(0, 0, 256, 256); }
    return c;
  }
  resize() {
    const w = this.cv.clientWidth || innerWidth, h = this.cv.clientHeight || innerHeight, d = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.dpr = d;
    this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
    this.ls = 0.4; this.lc.width = Math.ceil(w * this.ls); this.lc.height = Math.ceil(h * this.ls);
    this.base = Math.min(w, h);
    this.v = null;
  }
  setMap(m, weather) {
    if (this.map && this.map.id === m.id && this.map.seed === m.seed) { this.map = m; } else { this.map = m; this.art = null; this.art = paintMap(m); }
    this.weather = weather; this.ripples = []; this.tracers = []; this.throws = []; this.cam = null;
  }
  addNoise(n) {
    // A run of the same sound gets one label, so footsteps do not bury the screen in text.
    const quiet = this.ripples.some((r) => r.k === n.k && !r.quiet && r.t < 1.2 && Math.hypot(r.x - n.x, r.y - n.y) < 220);
    this.ripples.push({ ...n, t: 0, quiet }); if (this.ripples.length > 30) this.ripples.shift();
  }
  addShot(s) { this.tracers.push({ ...s, t: 0 }); }
  addThrow(s) { this.throws.push({ ...s, t: 0 }); }
  screen(x, y) { return [(x - this.cam.x) * this.scale + this.w / 2, (y - this.cam.y) * this.scale + this.h / 2]; }

  poly(c, x, y, r, a0, a1, n, apex) {
    c.beginPath();
    if (apex) c.moveTo(x, y);
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n, d = Math.min(r, castRay(this.map, x, y, a, r) + 13);
      c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    c.closePath();
  }
  light(x, y, r, k) { // hole in the darkness, all round
    const l = this.l, q = l.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(0,0,0,${k})`); q.addColorStop(0.65, `rgba(0,0,0,${k * 0.75})`); q.addColorStop(1, 'rgba(0,0,0,0)');
    l.fillStyle = q; this.poly(l, x, y, r, 0, Math.PI * 2, 96); l.fill();
  }
  cone(c, x, y, a, r, stops) {
    const q = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [p, s] of stops) q.addColorStop(p, s);
    c.fillStyle = q; this.poly(c, x, y, r, a - C.CONE_HALF, a + C.CONE_HALF, 56, true); c.fill();
  }

  /** s: {me, ents, prints, blips, pings, flares, flash, hs, time, dt, role, names} */
  draw(s) {
    const { g, map } = this, { me, dt } = s, W = WEATHER[this.weather], hunter = me.role === 'hunter';
    this.resize();
    const scale = this.scale = clamp(this.base / (hunter ? 420 : 370), 0.7, 2.4); // survivors see less, so zoom in
    const look = hunter && !me.fr ? 70 : 0, tx = me.x + Math.cos(me.a) * look, ty = me.y + Math.sin(me.a) * look;
    if (!this.cam || Math.hypot(this.cam.x - tx, this.cam.y - ty) > 400) this.cam = { x: tx, y: ty };
    const k = 1 - Math.exp(-dt * 7); this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    let cx = this.cam.x, cy = this.cam.y;
    if (this.shake > 0) { this.shake -= dt; cx += (Math.random() - 0.5) * 9 * this.shake; cy += (Math.random() - 0.5) * 9 * this.shake; }
    const z = scale * this.dpr, ox = this.w / 2 - cx * scale, oy = this.h / 2 - cy * scale;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#05070b'; g.fillRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(z, 0, 0, z, ox * this.dpr, oy * this.dpr);
    const vx = Math.max(0, cx - this.w / 2 / scale), vy = Math.max(0, cy - this.h / 2 / scale);
    const vw = Math.min(map.w * TILE - vx, this.w / scale + 2), vh = Math.min(map.h * TILE - vy, this.h / scale + 2);
    if (vw > 0 && vh > 0) g.drawImage(this.art.base, vx, vy, vw, vh, vx, vy, vw, vh);

    for (const d of map.doorList) {
      const px = d.x * TILE, py = d.y * TILE, vert = map.tiles[d.i - 1] !== T.WALL; // doorway in a vertical wall
      g.fillStyle = '#2a1e15'; g.fillRect(px, py, TILE, TILE); g.fillStyle = '#7a5433';
      if (map.open[d.i]) vert ? g.fillRect(px, py, TILE, 6) : g.fillRect(px, py, 6, TILE);
      else if (vert) { g.fillRect(px + 11, py, 10, TILE); g.fillStyle = '#d2b36a'; g.fillRect(px + 14, py + 22, 4, 4); } else { g.fillRect(px, py + 11, TILE, 10); g.fillStyle = '#d2b36a'; g.fillRect(px + 22, py + 14, 4, 4); }
    }
    for (const [x, y, a, life, blood] of s.prints) {
      g.save(); g.translate(x, y); g.rotate(a); g.globalAlpha = 0.25 + life * 0.7; g.fillStyle = blood ? '#a3171b' : '#c9c2a8';
      g.beginPath(); g.ellipse(3, 4, 4.4, 2.2, 0, 0, 7); g.ellipse(-5, -4, 4.4, 2.2, 0, 0, 7); g.fill(); g.restore();
    }
    g.globalAlpha = 1;
    if (s.hideSpot) { const px = s.hideSpot.x * TILE, py = s.hideSpot.y * TILE; g.strokeStyle = `rgba(160,255,190,${0.4 + Math.sin(s.time * 5) * 0.25})`; g.lineWidth = 2; g.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2); }

    for (const e of s.ents) if (!(e.f & 4)) person(g, e.x, e.y, e.a, { color: COLORS[e.color], hunter: e.hunter, downed: e.f & 2, phase: e.phase, alpha: e.alpha * (e.f & 8 ? 0.6 : 1) });
    if (!me.hid && me.st !== 'dead') person(g, me.x, me.y, me.a, { color: COLORS[me.color], hunter, downed: me.st === 'downed', phase: me.phase });
    if (vw > 0 && vh > 0) g.drawImage(this.art.top, vx, vy, vw, vh, vx, vy, vw, vh);
    // Leaves cover you, so show yourself faintly through them.
    if (me.hid || (me.st !== 'dead' && tileAtPx(map, me.x, me.y) === T.BUSH)) person(g, me.x, me.y, me.a, { color: COLORS[me.color], hunter, downed: me.st === 'downed', phase: me.phase, alpha: 0.55 });

    for (const t of this.throws) { t.t += dt / C.STONE_TIME; const p = Math.min(1, t.t); g.fillStyle = '#c8cdd0'; g.beginPath(); g.arc(t.x + (t.tx - t.x) * p, t.y + (t.ty - t.y) * p - Math.sin(p * Math.PI) * 26, 3.5, 0, 7); g.fill(); }
    this.throws = this.throws.filter((t) => t.t < 1);

    // ----- darkness -----
    const l = this.l, lz = scale * this.ls, flash = s.flash > 0 ? Math.min(1, s.flash / 0.25) : 0;
    l.setTransform(1, 0, 0, 1, 0, 0); l.globalCompositeOperation = 'source-over'; l.clearRect(0, 0, this.lc.width, this.lc.height);
    l.fillStyle = `rgba(3,5,11,${(hunter ? 0.965 : 0.94) - flash * 0.55})`; l.fillRect(0, 0, this.lc.width, this.lc.height);
    l.setTransform(lz, 0, 0, lz, ox * this.ls, oy * this.ls); l.globalCompositeOperation = 'destination-out';
    const beams = [];
    if (!me.fr) {
      if (hunter) { this.light(me.x, me.y, C.HUNTER_AWARE * W.vision * 1.15, 0.7); if (me.lt) beams.push([me, 1]); } else this.light(me.x, me.y, (me.hid ? C.HIDDEN_VIEW : C.SURV_VIEW) * W.vision * 1.1, me.hid ? 0.75 : 1);
    } else this.light(me.x, me.y, 40, 0.5);
    for (const e of s.ents) if (e.hunter && e.f & 1) beams.push([e, e.alpha * (e.f & 4 ? 0.6 : 0.9)]);
    for (const [b, a] of beams) this.cone(l, b.x, b.y, b.a, C.CONE_RANGE * W.vision * 1.06, [[0, `rgba(0,0,0,${0.97 * a})`], [0.55, `rgba(0,0,0,${0.85 * a})`], [0.85, `rgba(0,0,0,${0.5 * a})`], [1, 'rgba(0,0,0,0)']]);
    for (const t of this.tracers) if (t.t < 0.1) this.light(t.x, t.y, 180, 0.8);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(this.lc, 0, 0, this.w, this.h);
    g.setTransform(z, 0, 0, z, ox * this.dpr, oy * this.dpr);
    g.globalCompositeOperation = 'lighter';
    for (const [b, a] of beams) {
      this.cone(g, b.x, b.y, b.a, C.CONE_RANGE * W.vision, [[0, `rgba(255,225,150,${0.2 * a})`], [0.5, `rgba(255,215,140,${0.08 * a})`], [1, 'rgba(255,210,130,0)']]);
      if (b !== me) { const q = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, 22); q.addColorStop(0, `rgba(255,240,190,${0.8 * a})`); q.addColorStop(1, 'rgba(255,220,140,0)'); g.fillStyle = q; g.fillRect(b.x - 22, b.y - 22, 44, 44); }
    }
    for (const t of this.tracers) {
      t.t += dt; const a = Math.max(0, 1 - t.t / 0.18); if (!a) continue;
      g.strokeStyle = `rgba(255,220,140,${a})`; g.lineWidth = 2; g.beginPath(); g.moveTo(t.x + Math.cos(t.a) * 24, t.y + Math.sin(t.a) * 24); g.lineTo(t.x + Math.cos(t.a) * t.d, t.y + Math.sin(t.a) * t.d); g.stroke();
      const q = g.createRadialGradient(t.x + Math.cos(t.a) * 24, t.y + Math.sin(t.a) * 24, 0, t.x + Math.cos(t.a) * 24, t.y + Math.sin(t.a) * 24, 34); q.addColorStop(0, `rgba(255,235,170,${a})`); q.addColorStop(1, 'rgba(255,160,60,0)'); g.fillStyle = q; g.fillRect(t.x - 70, t.y - 70, 140, 140);
    }
    this.tracers = this.tracers.filter((t) => t.t < 0.2);
    g.globalCompositeOperation = 'source-over';

    // ----- readable overlays, drawn over the dark -----
    g.textAlign = 'center'; g.font = '600 10px system-ui,sans-serif';
    for (const e of s.ents) {
      if (e.f & 4) continue;
      g.globalAlpha = e.alpha * 0.85; g.fillStyle = e.hunter ? '#ff7b6e' : COLORS[e.color]; g.fillText(e.name, e.x, e.y - 18);
      if (e.f & 2) { g.lineWidth = 3; g.strokeStyle = '#ff4d4d'; g.beginPath(); g.arc(e.x, e.y, 19, -1.57, -1.57 + 6.28 * ((e.b || 0) / C.BLEED)); g.stroke(); if (e.rv > 0) { g.strokeStyle = '#7dff9b'; g.beginPath(); g.arc(e.x, e.y, 23, -1.57, -1.57 + 6.28 * e.rv); g.stroke(); } }
    }
    g.globalAlpha = 1;
    for (const r of this.ripples) {
      r.t += dt; const p = r.t / 1.6; if (p >= 1 || s.ents.some((e) => e.hunter !== hunter && !(e.f & 4) && Math.hypot(e.x - r.x, e.y - r.y) < 60)) continue; // already in plain sight
      const [label, col] = KIND[r.k] || ['', '#fff'], a = (1 - p) * (0.35 + r.v * 0.65);
      const [sx, sy] = this.screen(r.x, r.y), off = sx < 30 || sy < 50 || sx > this.w - 30 || sy > this.h - 30;
      g.globalAlpha = a; g.strokeStyle = g.fillStyle = col;
      if (off) { if (!r.quiet) this.edge(r.x, r.y, col, a, ox, oy, z, label); } else {
        g.lineWidth = 2; for (const q of [0, 0.22]) { const rr = (p - q) * 60; if (rr > 0) { g.beginPath(); g.arc(r.x, r.y, rr, 0, 7); g.stroke(); } }
        if (!r.quiet) { g.font = '600 9px system-ui,sans-serif'; g.fillText(label, r.x, r.y - 8 - p * 10); }
      }
      g.globalAlpha = 1;
    }
    this.ripples = this.ripples.filter((r) => r.t < 1.6);
    for (const [x, y] of s.blips) { const p = (s.time * 2.2) % 1; g.strokeStyle = `rgba(255,80,70,${1 - p})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5 + p * 16, 0, 7); g.stroke(); g.fillStyle = '#ff5046'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
    if (s.sensorT > 0) { const p = 1 - s.sensorT / C.SENSOR_TIME, r = ((p * 3) % 1) * C.SENSOR_RANGE; g.strokeStyle = `rgba(255,80,70,${0.5 * (1 - r / C.SENSOR_RANGE)})`; g.lineWidth = 2; g.beginPath(); g.arc(me.x, me.y, r, 0, 7); g.stroke(); }
    for (const [x, y, id, down] of s.pings) { if (id !== me.i) this.mark(x, y, down ? '#ff5a4f' : COLORS[s.names[id]?.color ?? 0], (down ? 'HELP ' : '') + (s.names[id]?.name || ''), ox, oy, z, s.time); }
    for (const [x, y] of s.flares) this.mark(x, y, '#ff5a4f', 'HUNTER', ox, oy, z, s.time);

    // Progress rings around yourself
    const ring = (r, v, col) => { if (v > 0) { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(me.x, me.y, r, -1.57, -1.57 + 6.28 * Math.min(1, v)); g.stroke(); } };
    ring(24, me.tp, hunter ? '#ff5a4f' : '#7dff9b');
    if (me.st === 'downed') { ring(20, (me.bleed || 0) / C.BLEED, '#ff4d4d'); ring(25, me.rv, '#7dff9b'); }
    if (me.con && me.dw > 0) ring(20, me.dw, '#ffb14d');
    if (hunter && !me.fr && me.st === 'alive') { g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1; const d = 64; g.beginPath(); g.arc(me.x + Math.cos(me.a) * d, me.y + Math.sin(me.a) * d, 5, 0, 7); g.stroke(); }

    // ----- weather and vignette, in screen space -----
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.weather === 'fog') for (let i = 0; i < 6; i++) { const sz = this.w * 0.75, x = ((s.time * (9 + i * 3) + i * 331 - cx * 0.4) % (this.w + sz) + this.w + sz) % (this.w + sz) - sz, y = ((i * 0.37) % 1) * this.h - sz / 2 + Math.sin(s.time * 0.3 + i) * 30; g.drawImage(this.fog, x, y, sz, sz); }
    if (this.weather === 'rain' || this.weather === 'storm') {
      g.strokeStyle = 'rgba(160,190,220,.2)'; g.lineWidth = 1; g.beginPath();
      for (const d of this.drop) { const y = ((d[1] + s.time * 1.5 * d[2]) % 1) * (this.h + 40) - 20, x = ((d[0] - y * 0.0004 + 1) % 1) * this.w; g.moveTo(x, y); g.lineTo(x - 4, y + 16 * d[2]); }
      g.stroke();
    }
    if (flash) { g.fillStyle = `rgba(200,215,255,${flash * 0.28})`; g.fillRect(0, 0, this.w, this.h); }
    const key = this.w + 'x' + this.h;
    if (this.vk !== key) { const q = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.42, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.55); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,.6)'); this.v = q; this.vk = key; }
    g.fillStyle = this.v || 'transparent'; g.fillRect(0, 0, this.w, this.h);
    if (s.pulse > 0) { // red edges when hurt or afraid
      const q = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.4, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.52); q.addColorStop(0, 'rgba(150,8,12,0)'); q.addColorStop(1, `rgba(170,8,12,${s.pulse * 0.55})`); g.fillStyle = q; g.fillRect(0, 0, this.w, this.h);
    }
  }
  edge(x, y, col, a, ox, oy, z, label) {
    const g = this.g, [sx, sy] = this.screen(x, y), px = clamp(sx, 34, this.w - 34), py = clamp(sy, 60, this.h - 34), an = Math.atan2(sy - py, sx - px);
    g.save(); g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.translate(px, py); g.globalAlpha = a; g.fillStyle = col;
    g.font = '600 10px system-ui,sans-serif'; g.fillText(label, 0, py < 100 ? 22 : -14); g.rotate(an); g.beginPath(); g.moveTo(13, 0); g.lineTo(-5, -8); g.lineTo(-5, 8); g.fill(); g.restore();
  }
  mark(x, y, col, label, ox, oy, z, time) {
    const g = this.g, [sx, sy] = this.screen(x, y);
    if (sx < 30 || sy < 50 || sx > this.w - 30 || sy > this.h - 30) return this.edge(x, y, col, 0.9, ox, oy, z, label);
    const b = Math.sin(time * 6) * 3; g.fillStyle = col; g.globalAlpha = 0.9; g.beginPath(); g.moveTo(x, y - 14 + b); g.lineTo(x - 7, y - 26 + b); g.lineTo(x + 7, y - 26 + b); g.fill(); g.font = '700 10px system-ui,sans-serif'; g.fillText(label, x, y - 30 + b); g.globalAlpha = 1;
  }
}
