import { TILE, T, C, WEATHER, COLORS } from '../shared/constants.js';
import { castRay, clamp, tileAtPx } from '../shared/util.js';
import { paintMap, pale } from './art.js';
import { drawGlow, drawProps } from './world.js';
import { dropCloaks, drawChar } from './sprites.js';
import { Fx } from './fx.js';

// Sounds you hear are drawn as pale rings. Only danger (the gun) is red, as in Limbo.
const KIND = { step: ['footstep', '#d8d8d4'], run: ['running', '#f2f2ee'], rustle: ['rustling', '#a9b0a8'], door: ['door', '#c8c2b8'], stone: ['clatter', '#c4c8cc'], glass: ['glass', '#e8f4f8'], shot: ['GUNSHOT', '#ff5a4f'], hide: ['creak', '#b0b0c0'], search: ['searching', '#e8c0b8'], gate: ['the gate', '#fff2c4'], machine: ['machinery', '#ffcf80'], bang: ['BANG', '#ff7b6e'], spark: ['sparks', '#ffe6b0'], snap: ['a trap', '#ff7b6e'], set: ['clink', '#c4c8cc'] };
const GOLD = '#fff1c2';

export class View {
  constructor(cv) {
    this.cv = cv; this.g = cv.getContext('2d', { alpha: false });
    this.lc = document.createElement('canvas'); this.l = this.lc.getContext('2d');
    this.ripples = []; this.tracers = []; this.drops = []; this.throws = []; this.bursts = [];
    this.fxs = new Fx(); this.rays = null; this.fx = 'full'; this.dprCap = 1.25; this.nRay = 72; this.nCone = 44;
    this.drop = Array.from({ length: 90 }, () => [Math.random(), Math.random(), 0.6 + Math.random() * 0.7]);
    this.dust = Array.from({ length: 16 }, () => ({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.9, ph: Math.random() * 6.3 }));
    this.fade = 1; this.fadeTo = 0; // 1 = black. Rounds fade in from the dark and out into it.
    this.resize();
  }
  /** Quality tiers: fewer rays and a smaller canvas on slower phones. */
  setQuality(fx) {
    if (fx === this.fx && this.dprCap) return;
    this.fx = fx; this.dprCap = fx === 'full' ? 1.25 : 1; this.nRay = fx === 'full' ? 72 : 44; this.nCone = fx === 'full' ? 44 : 28; this.w = 0;
  }
  /** Light rays from the gate, drawn once and then only rotated. */
  makeRays() {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9, w = 0.05 + (i % 3) * 0.025, len = 230 + (i % 3) * 20, rg = g.createRadialGradient(256, 256, 0, 256, 256, len);
      rg.addColorStop(0, 'rgba(255,248,225,.16)'); rg.addColorStop(1, 'rgba(255,248,225,0)');
      g.fillStyle = rg; g.beginPath(); g.moveTo(256, 256); g.lineTo(256 + Math.cos(a - w) * len, 256 + Math.sin(a - w) * len); g.lineTo(256 + Math.cos(a + w) * len, 256 + Math.sin(a + w) * len); g.closePath(); g.fill();
    }
    return c;
  }
  resize() {
    const w = this.cv.clientWidth || innerWidth, h = this.cv.clientHeight || innerHeight, d = Math.min(window.devicePixelRatio || 1, this.dprCap);
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.dpr = d;
    this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
    this.ls = 0.35; this.lc.width = Math.ceil(w * this.ls); this.lc.height = Math.ceil(h * this.ls);
    this.base = Math.min(w, h);
    this.v = null;
  }
  setMap(m, weather) {
    if (this.map && this.map.id === m.id && this.map.seed === m.seed) { this.map = m; } else { this.map = m; this.art = null; this.art = paintMap(m); }
    this.weather = weather; dropCloaks(); this.fxs.clear(); this.ripples = []; this.tracers = []; this.throws = []; this.bursts = []; this.cam = null;
  }
  addNoise(n) {
    // A run of the same sound gets one label, so footsteps do not bury the screen in text.
    const quiet = this.ripples.some((r) => r.k === n.k && !r.quiet && r.t < 1.2 && Math.hypot(r.x - n.x, r.y - n.y) < 220);
    this.ripples.push({ ...n, t: 0, quiet }); if (this.ripples.length > 30) this.ripples.shift();
  }
  char(g, o) { if (o.hunter) o.shoot = this.tracers.some((t) => t.t < 0.14 && Math.hypot(t.x - o.x, t.y - o.y) < 8); drawChar(g, o); }
  addShot(s) { this.tracers.push({ ...s, t: 0 }); }
  addThrow(s) { this.throws.push({ ...s, t: 0 }); }
  /** Motes of light that lift off a spot, e.g. someone slipping out of the gate. */
  addBurst(x, y, n = 26) { for (let i = 0; i < n; i++) this.bursts.push({ x: x + (Math.random() - 0.5) * 30, y: y + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 50, t: 0, life: 1.2 + Math.random() * 1.2, r: 1 + Math.random() * 2 }); }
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
    l.fillStyle = q; this.poly(l, x, y, r, 0, Math.PI * 2, this.nRay); l.fill();
  }
  cone(c, x, y, a, r, stops) {
    const q = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [p, s] of stops) q.addColorStop(p, s);
    c.fillStyle = q; this.poly(c, x, y, r, a - C.CONE_HALF, a + C.CONE_HALF, this.nCone, true); c.fill();
  }

  /** The gate, lit from within: a barred ring while locked, a beacon once the siren has opened it. */
  gateWorld(g, e, time) {
    const { x, y } = e, r = C.EXIT_R;
    g.save(); g.translate(x, y);
    g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(0, 0, r + 8, 0, 7); g.fill();
    if (e.open) {
      const pulse = 0.85 + Math.sin(time * 2.4) * 0.15, q = g.createRadialGradient(0, 0, 0, 0, 0, r + 14);
      q.addColorStop(0, `rgba(255,252,238,${0.95 * pulse})`); q.addColorStop(0.55, `rgba(255,244,214,${0.55 * pulse})`); q.addColorStop(1, 'rgba(255,240,200,0)');
      g.fillStyle = q; g.beginPath(); g.arc(0, 0, r + 14, 0, 7); g.fill();
      g.strokeStyle = `rgba(255,248,225,${0.8 * pulse})`; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
    } else {
      g.strokeStyle = `rgba(190,190,184,${0.35 + Math.sin(time * 1.6) * 0.1})`; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
      g.lineWidth = 3; g.strokeStyle = 'rgba(25,25,26,.95)'; // iron bars
      for (let i = -3; i <= 3; i++) { const bx = (i * r) / 3.6; g.beginPath(); g.moveTo(bx, -Math.sqrt(Math.max(0, r * r - bx * bx))); g.lineTo(bx, Math.sqrt(Math.max(0, r * r - bx * bx))); g.stroke(); }
      g.strokeStyle = 'rgba(150,150,146,.5)'; g.lineWidth = 1; for (let i = -3; i <= 3; i++) { const bx = (i * r) / 3.6 - 1; g.beginPath(); g.moveTo(bx, -Math.sqrt(Math.max(0, r * r - bx * bx)) + 2); g.lineTo(bx, Math.sqrt(Math.max(0, r * r - bx * bx)) - 2); g.stroke(); }
    }
    g.restore();
  }
  /** Glow and rays drawn over the darkness, so the gate can be seen from far away through the fog. */
  gateGlow(g, e, time, full) {
    const { x, y } = e;
    if (!e.open) { const a = 0.07 + Math.sin(time * 1.6) * 0.03, q = g.createRadialGradient(x, y, 0, x, y, 90); q.addColorStop(0, `rgba(220,220,214,${a * 2})`); q.addColorStop(1, 'rgba(220,220,214,0)'); g.fillStyle = q; g.fillRect(x - 90, y - 90, 180, 180); return; }
    const pulse = 0.85 + Math.sin(time * 2.4) * 0.15, R = 300, q = g.createRadialGradient(x, y, 0, x, y, R);
    q.addColorStop(0, `rgba(255,248,225,${0.55 * pulse})`); q.addColorStop(0.3, `rgba(255,240,205,${0.2 * pulse})`); q.addColorStop(1, 'rgba(255,235,190,0)');
    g.fillStyle = q; g.fillRect(x - R, y - R, R * 2, R * 2);
    if (!full) return;
    this.rays ??= this.makeRays();
    const k = (0.7 + Math.sin(time * 0.7) * 0.3) * pulse;
    for (const [dir, sc] of [[1, 1.5], [-1, 1.25]]) { g.save(); g.translate(x, y); g.rotate(time * 0.05 * dir); g.globalAlpha = k; g.drawImage(this.rays, -256 * sc, -256 * sc, 512 * sc, 512 * sc); g.restore(); }
  }

  /** s: {me, ents, prints, blips, pings, flares, flash, hs, time, dt, role, names, exit, fx} */
  draw(s) {
    const { g, map } = this, { me, dt } = s, W = WEATHER[this.weather], hunter = me.role === 'hunter';
    const fx = s.fx || 'full', full = fx === 'full', some = fx !== 'off';
    this.setQuality(fx); this.resize();
    const scale = this.scale = clamp(this.base / (hunter ? 420 : 370), 0.7, 2.4); // survivors see less, so zoom in
    const look = hunter && !me.fr ? 70 : 0, tx = me.x + Math.cos(me.a) * look, ty = me.y + Math.sin(me.a) * look;
    if (!this.cam || Math.hypot(this.cam.x - tx, this.cam.y - ty) > 400) this.cam = { x: tx, y: ty };
    const k = 1 - Math.exp(-dt * 7); this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    let cx = this.cam.x, cy = this.cam.y;
    if (this.shake > 0) { this.shake -= dt; if (!s.reduced) { cx += (Math.random() - 0.5) * 9 * this.shake; cy += (Math.random() - 0.5) * 9 * this.shake; } }
    const z = scale * this.dpr, ox = this.w / 2 - cx * scale, oy = this.h / 2 - cy * scale;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#030304'; g.fillRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(z, 0, 0, z, ox * this.dpr, oy * this.dpr);
    const vx = Math.max(0, cx - this.w / 2 / scale), vy = Math.max(0, cy - this.h / 2 / scale);
    const vw = Math.min(map.w * TILE - vx, this.w / scale + 2), vh = Math.min(map.h * TILE - vy, this.h / scale + 2);
    if (vw > 0 && vh > 0) g.drawImage(this.art.base, vx, vy, vw, vh, vx, vy, vw, vh);

    for (const d of map.doorList) {
      const px = d.x * TILE, py = d.y * TILE, vert = map.tiles[d.i - 1] !== T.WALL; // doorway in a vertical wall
      g.fillStyle = '#121214'; g.fillRect(px, py, TILE, TILE); g.fillStyle = '#6a6862';
      if (map.open[d.i]) vert ? g.fillRect(px, py, TILE, 6) : g.fillRect(px, py, 6, TILE);
      else if (vert) { g.fillRect(px + 11, py, 10, TILE); g.fillStyle = '#c4c0b4'; g.fillRect(px + 14, py + 22, 4, 4); } else { g.fillRect(px, py + 11, TILE, 10); g.fillStyle = '#c4c0b4'; g.fillRect(px + 22, py + 14, 4, 4); }
    }
    if (s.exit) this.gateWorld(g, s.exit, s.time);
    if (s.mission) drawProps(g, s.mission);
    for (const [x, y, a, life, blood] of s.prints) {
      g.save(); g.translate(x, y); g.rotate(a); g.globalAlpha = 0.2 + life * 0.6; g.fillStyle = blood ? '#7a1014' : '#d4d4ce';
      g.beginPath(); g.ellipse(3, 4, 4.4, 2.2, 0, 0, 7); g.ellipse(-5, -4, 4.4, 2.2, 0, 0, 7); g.fill(); g.restore();
    }
    g.globalAlpha = 1;
    if (s.hideSpot) { const px = s.hideSpot.x * TILE, py = s.hideSpot.y * TILE; g.strokeStyle = `rgba(240,240,232,${0.4 + Math.sin(s.time * 5) * 0.25})`; g.lineWidth = 2; g.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2); }

    if (some) { // dust behind anyone running
      this.dustT = (this.dustT || 0) - dt;
      if (this.dustT <= 0) { this.dustT = 0.09; for (const e of s.ents) if (e.run && !(e.f & 4)) this.fxs.puff(e.x, e.y, e.a); if (me.run) this.fxs.puff(me.x, me.y, me.a); }
      this.fxs.drawGround(g, dt);
    }
    for (const e of s.ents) if (!(e.f & 4)) this.char(g, { id: e.i, x: e.x, y: e.y, a: e.a, hunter: e.hunter, color: COLORS[e.color], phase: e.phase, t: s.time, alpha: e.alpha * (e.f & 8 ? 0.6 : 1), walk: e.walk, run: e.run, down: e.f & 2, snared: e.f & 32, ko: e.f & 64, repair: e.f & 128, carry: e.f & 256 });
    const mine = (alpha) => ({ id: me.i, x: me.x, y: me.y, a: me.a, hunter, color: COLORS[me.color], phase: me.phase, t: s.time, alpha, walk: me.walk, run: me.run, sneak: me.sneak, down: me.st === 'downed', snared: me.sn > 0, ko: me.ko > 0, repair: me.rp, carry: me.cy });
    if (!me.hid && me.st !== 'dead' && me.st !== 'escaped') this.char(g, mine(1));
    if (vw > 0 && vh > 0) g.drawImage(this.art.top, vx, vy, vw, vh, vx, vy, vw, vh);
    // Leaves cover you, so show yourself faintly through them.
    if (me.hid || (me.st !== 'dead' && me.st !== 'escaped' && tileAtPx(map, me.x, me.y) === T.BUSH)) this.char(g, mine(0.55));

    for (const t of this.throws) { t.t += dt / C.STONE_TIME; const p = Math.min(1, t.t); g.fillStyle = '#d4d6d8'; g.beginPath(); g.arc(t.x + (t.tx - t.x) * p, t.y + (t.ty - t.y) * p - Math.sin(p * Math.PI) * 26, 3.5, 0, 7); g.fill(); }
    this.throws = this.throws.filter((t) => t.t < 1);

    // ----- darkness -----
    const l = this.l, lz = scale * this.ls, flash = s.flash > 0 ? Math.min(1, s.flash / 0.25) : 0;
    l.setTransform(1, 0, 0, 1, 0, 0); l.globalCompositeOperation = 'source-over'; l.clearRect(0, 0, this.lc.width, this.lc.height);
    l.fillStyle = `rgba(2,2,3,${(hunter ? 0.97 : 0.95) - flash * 0.55})`; l.fillRect(0, 0, this.lc.width, this.lc.height);
    l.setTransform(lz, 0, 0, lz, ox * this.ls, oy * this.ls); l.globalCompositeOperation = 'destination-out';
    const beams = [];
    if (!me.fr) {
      if (hunter) { this.light(me.x, me.y, C.HUNTER_AWARE * W.vision * 1.15, 0.7); if (me.lt) beams.push([me, 1]); } else this.light(me.x, me.y, (me.hid ? C.HIDDEN_VIEW : C.SURV_VIEW) * W.vision * 1.1, me.hid ? 0.75 : 1);
    } else this.light(me.x, me.y, 40, 0.5);
    for (const e of s.ents) if (e.hunter && e.f & 1) beams.push([e, e.alpha * (e.f & 4 ? 0.6 : 0.9)]);
    for (const [b, a] of beams) this.cone(l, b.x, b.y, b.a, C.CONE_RANGE * W.vision * 1.06, [[0, `rgba(0,0,0,${0.97 * a})`], [0.55, `rgba(0,0,0,${0.85 * a})`], [0.85, `rgba(0,0,0,${0.5 * a})`], [1, 'rgba(0,0,0,0)']]);
    if (s.exit) this.light(s.exit.x, s.exit.y, s.exit.open ? 190 : 70, s.exit.open ? 0.9 : 0.35);
    if (s.mission) for (const w of s.mission.sw) this.light(w.x, w.y, w.done ? 120 : 64, w.done ? 0.75 : 0.4);
    for (const t of this.tracers) if (t.t < 0.1) this.light(t.x, t.y, 180, 0.8);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(this.lc, 0, 0, this.w, this.h);
    g.setTransform(z, 0, 0, z, ox * this.dpr, oy * this.dpr);
    g.globalCompositeOperation = 'lighter';
    for (const [b, a] of beams) {
      this.cone(g, b.x, b.y, b.a, C.CONE_RANGE * W.vision, [[0, `rgba(255,246,220,${0.2 * a})`], [0.5, `rgba(255,240,205,${0.08 * a})`], [1, 'rgba(255,236,196,0)']]);
      if (b !== me) { const q = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, 22); q.addColorStop(0, `rgba(255,248,225,${0.8 * a})`); q.addColorStop(1, 'rgba(255,236,190,0)'); g.fillStyle = q; g.fillRect(b.x - 22, b.y - 22, 44, 44); }
    }
    if (s.exit && some) this.gateGlow(g, s.exit, s.time, full);
    if (s.mission && some) drawGlow(g, s.mission);
    if (some) this.fxs.drawLight(g, dt);
    for (const t of this.tracers) {
      t.t += dt; const a = Math.max(0, 1 - t.t / 0.18); if (!a) continue;
      g.strokeStyle = `rgba(255,236,190,${a})`; g.lineWidth = 2; g.beginPath(); g.moveTo(t.x + Math.cos(t.a) * 24, t.y + Math.sin(t.a) * 24); g.lineTo(t.x + Math.cos(t.a) * t.d, t.y + Math.sin(t.a) * t.d); g.stroke();
      const q = g.createRadialGradient(t.x + Math.cos(t.a) * 24, t.y + Math.sin(t.a) * 24, 0, t.x + Math.cos(t.a) * 24, t.y + Math.sin(t.a) * 24, 34); q.addColorStop(0, `rgba(255,245,210,${a})`); q.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = q; g.fillRect(t.x - 70, t.y - 70, 140, 140);
    }
    this.tracers = this.tracers.filter((t) => t.t < 0.2);
    for (const b of this.bursts) { // light lifting off, e.g. a survivor slipping through the gate
      b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; const a = Math.max(0, 1 - b.t / b.life);
      g.fillStyle = `rgba(255,248,225,${a * 0.9})`; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill();
    }
    this.bursts = this.bursts.filter((b) => b.t < b.life);
    g.globalCompositeOperation = 'source-over';

    // ----- readable overlays, drawn over the dark -----
    g.textAlign = 'center'; g.font = '600 10px system-ui,sans-serif';
    for (const e of s.ents) {
      if (e.f & 4) continue;
      g.globalAlpha = e.alpha * 0.85; g.fillStyle = e.hunter ? '#ff7b6e' : pale(COLORS[e.color]); g.fillText(e.name, e.x, e.y - 18);
      if (e.f & 2) { g.lineWidth = 3; g.strokeStyle = '#ff4d4d'; g.beginPath(); g.arc(e.x, e.y, 19, -1.57, -1.57 + 6.28 * ((e.b || 0) / C.BLEED)); g.stroke(); if (e.rv > 0) { g.strokeStyle = '#f4f4ec'; g.beginPath(); g.arc(e.x, e.y, 23, -1.57, -1.57 + 6.28 * e.rv); g.stroke(); } }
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
    const CALL = ['HERE', 'HELP', 'GO', 'HUNTER!'];
    for (const [x, y, id, kind] of s.pings) { if (id !== me.i) this.mark(x, y, kind === 1 || kind === 3 ? '#ff5a4f' : pale(COLORS[s.names[id]?.color ?? 0]), `${CALL[kind] || 'HERE'} · ${s.names[id]?.name || ''}`, ox, oy, z, s.time); }
    for (const [x, y] of s.flares) this.mark(x, y, '#ff5a4f', 'HUNTER', ox, oy, z, s.time);
    for (const m of s.marks || []) this.mark(m.x, m.y, m.col, m.label, ox, oy, z, s.time);

    // Progress rings around yourself
    const ring = (r, v, col) => { if (v > 0) { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(me.x, me.y, r, -1.57, -1.57 + 6.28 * Math.min(1, v)); g.stroke(); } };
    ring(24, me.tp, hunter ? '#ff5a4f' : '#f4f4ec');
    if (me.st === 'downed') { ring(20, (me.bleed || 0) / C.BLEED, '#ff4d4d'); ring(25, me.rv, '#f4f4ec'); }
    if (me.con && me.dw > 0) ring(20, me.dw, '#ffb14d');
    if (me.esc > 0) ring(28, me.esc, GOLD);
    if (hunter && !me.fr && me.st === 'alive') { g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1; const d = 64; g.beginPath(); g.arc(me.x + Math.cos(me.a) * d, me.y + Math.sin(me.a) * d, 5, 0, 7); g.stroke(); }

    // ----- weather, fog, grain and vignette, in screen space -----
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (full && !s.reduced) { // dust drifting through the light
      g.fillStyle = '#e8e8e0';
      for (const d of this.dust) {
        const x = (((d.x + s.time * 0.008 * d.z - cx * 0.0004 * d.z) % 1) + 1) % 1 * this.w, y = (((d.y - s.time * 0.012 * d.z + cy * 0.0003 * d.z) % 1) + 1) % 1 * this.h;
        g.globalAlpha = (0.12 + Math.sin(s.time * 0.9 + d.ph) * 0.08) * d.z; g.fillRect(x, y, 1.6 * d.z, 1.6 * d.z);
      }
      g.globalAlpha = 1;
    }
    if (some && (this.weather === 'rain' || this.weather === 'storm')) {
      g.strokeStyle = 'rgba(190,200,210,.2)'; g.lineWidth = 1; g.beginPath();
      for (const d of this.drop) { const y = ((d[1] + s.time * 1.5 * d[2]) % 1) * (this.h + 40) - 20, x = ((d[0] - y * 0.0004 + 1) % 1) * this.w; g.moveTo(x, y); g.lineTo(x - 4, y + 16 * d[2]); }
      g.stroke();
    }
    if (flash) { g.fillStyle = `rgba(215,220,230,${flash * 0.28})`; g.fillRect(0, 0, this.w, this.h); }
    if (s.pulse > 0) { // red edges when hurt or afraid
      const q = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.4, this.w / 2, this.h / 2, Math.hypot(this.w, this.h) * 0.52); q.addColorStop(0, 'rgba(150,8,12,0)'); q.addColorStop(1, `rgba(170,8,12,${s.pulse * 0.55})`); g.fillStyle = q; g.fillRect(0, 0, this.w, this.h);
    }
    if (s.exit) this.gateCompass(g, s.exit, s, ox, oy, z);
    // fades: in from black at the start of a round, out into it at the end
    this.fade += Math.sign(this.fadeTo - this.fade) * Math.min(Math.abs(this.fadeTo - this.fade), dt * (this.fadeTo ? 0.9 : 0.7));
    if (this.fade > 0.003) { g.fillStyle = `rgba(0,0,0,${this.fade})`; g.fillRect(0, 0, this.w, this.h); }
  }

  /** A pointer at the screen edge towards the gate, with the distance to it. */
  gateCompass(g, e, s, ox, oy, z) {
    const [sx, sy] = this.screen(e.x, e.y), me = s.me, m = 44;
    const on = sx > m && sx < this.w - m && sy > 70 && sy < this.h - m;
    const d = Math.round(Math.hypot(e.x - me.x, e.y - me.y) / 20), t = Math.ceil(e.t || 0);
    const label = e.open ? `EXIT ${d}m` : e.sealed ? 'SEALED' : e.t > 0 ? `GATE ${t}s` : `GATE ${d}m`;
    const pulse = e.open ? 0.75 + Math.sin(s.time * 4) * 0.25 : 0.55;
    g.save(); g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.textAlign = 'center'; g.font = '700 11px system-ui,sans-serif';
    if (on) { // above the gate itself
      g.globalAlpha = e.open ? 0.95 : 0.6; g.fillStyle = e.open ? GOLD : '#cfcfc8'; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 3; g.strokeText(label, sx, sy - C.EXIT_R * this.scale - 12); g.fillText(label, sx, sy - C.EXIT_R * this.scale - 12);
    } else {
      const px = clamp(sx, m, this.w - m), py = clamp(sy, 96, this.h - m), an = Math.atan2(sy - py, sx - px);
      g.translate(px, py); g.globalAlpha = pulse; g.fillStyle = e.open ? GOLD : '#bdbdb6';
      g.save(); g.rotate(an); g.shadowColor = e.open ? 'rgba(255,240,190,.9)' : 'transparent'; g.shadowBlur = e.open ? 12 : 0; g.beginPath(); g.moveTo(16, 0); g.lineTo(-7, -10); g.lineTo(-3, 0); g.lineTo(-7, 10); g.closePath(); g.fill(); g.restore();
      const below = py < this.h / 2; g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 3; g.strokeText(label, 0, below ? 28 : -18); g.fillText(label, 0, below ? 28 : -18);
    }
    g.restore();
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
