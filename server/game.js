import { TILE, T, C, SURFACE, WEATHER, surfaceOf } from '../shared/constants.js';
import { angDiff, castRay, clamp, dist, freeNeighbor, hasLOS, stepMove, tileAtPx } from '../shared/util.js';
import { generateMap } from '../shared/maps.js';
import { botThink } from './bots.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const EMPTY = { mx: 0, my: 0, aim: 0, spr: 0, snk: 0, act: 0, ev: [] };

/** One round. Pure simulation: no sockets and no timers, so it runs in Node and in the browser. */
export class Game {
  /** players: [{id,name,color,role,bot}] */
  constructor({ mapId, seed, weather, objective, roundTime, players }) {
    this.map = generateMap(mapId, seed);
    this.weatherId = weather; this.W = WEATHER[weather];
    this.objective = objective; this.roundTime = roundTime;
    this.time = 0; this.tickNo = 0; this.kills = 0; this.over = null;
    this.prints = []; this.stones = []; this.doorT = new Map(); this.hideOcc = new Map(); this.feed = [];
    this.nextFlash = 6 + Math.random() * 6; this.flash = 0; this.mask = 0;
    this.players = new Map();
    const pool = this.map.spawns.slice().sort(() => Math.random() - 0.5);
    const base = pool.shift();
    const far = pool.filter((s) => dist(s.x, s.y, base.x, base.y) > 10 * TILE);
    const rest = far.concat(pool.filter((s) => !far.includes(s)));
    let h = 0, n = 0;
    for (const d of players) {
      const hunter = d.role === 'hunter';
      const s = hunter ? base : rest[n++ % rest.length];
      this.players.set(d.id, {
        ...d, x: s.x + (hunter ? h++ * 6 : 0), y: s.y, aim: Math.random() * 6.28, state: 'alive',
        stam: 100, lock: false, delay: 0, moved: 0, hidden: false, hideIdx: -1, exposed: 0, concealed: false, stillT: 0,
        bleed: 0, revive: 0, finish: 0, touched: 0, listen: false, frozen: hunter, light: hunter,
        ammo: C.MAG, reserve: C.RESERVE, reload: 0, fireCd: 0, sensorCd: 0, sensorT: 0, searchCd: 0, hideCd: 0, stones: C.STONES, pingCd: 0,
        input: { ...EMPTY }, queue: [], credit: 0, ack: 0, stride: 0, printD: 0, loud: 0, dwell: 0,
        noises: [], events: [], pings: [], flares: [], spec: 0, stats: { kills: 0, revives: 0, survived: false },
      });
    }
    this.all = [...this.players.values()];
    this.hunters = this.all.filter((p) => p.role === 'hunter');
    this.survivors = this.all.filter((p) => p.role === 'survivor');
  }

  get left() { return Math.max(0, this.roundTime - this.time); }
  get headStart() { return Math.max(0, C.HEAD_START - this.time); }
  say(msg) { for (const p of this.all) p.events.push({ k: 'feed', msg }); }
  tell(list, ev) { for (const p of list) p.events.push(ev); }

  pushInput(id, m) {
    const p = this.players.get(id);
    if (!p || p.bot || p.queue.length > 20) return;
    const num = (v) => (Number.isFinite(v) ? v : 0);
    const f = m.f | 0;
    p.queue.push({
      s: m.s | 0, mx: clamp(num(m.x), -1, 1), my: clamp(num(m.y), -1, 1), aim: num(m.a),
      spr: f & 1, snk: f & 2, act: f & 4, ev: Array.isArray(m.e) ? m.e.slice(0, 6) : [],
    });
  }

  // ---------- perception ----------
  viewOf(p) {
    const v = this.W.vision;
    if (p.role === 'hunter') return { aware: C.HUNTER_AWARE * v, cone: p.light ? C.CONE_RANGE * v : 0 };
    return { aware: (p.hidden ? C.HIDDEN_VIEW : C.SURV_VIEW) * v, cone: 0 };
  }
  inView(v, x, y) {
    const d = dist(v.x, v.y, x, y), view = this.viewOf(v);
    const seen = d <= view.aware || (view.cone && d <= view.cone && angDiff(Math.atan2(y - v.y, x - v.x), v.aim) <= C.CONE_HALF)
      || (this.flash > 0 && d <= C.FLASH_VIEW);
    return !!seen && hasLOS(this.map, v.x, v.y, x, y);
  }
  /** 0 = unseen, 1 = seen, 2 = only the flashlight is seen. The only source of what a client (or bot) learns. */
  sees(v, t) {
    if (t === v || t.state === 'dead') return 0;
    if (t.concealed && t.role !== v.role) return 0;
    if (v.role === 'hunter' && this.headStart > 0 && t.role !== 'hunter') return 0;
    if (this.inView(v, t.x, t.y)) return 1;
    if (v.role === 'survivor' && t.role === 'hunter' && t.light && dist(v.x, v.y, t.x, t.y) <= C.BEAM_SEEN * this.W.vision && hasLOS(this.map, v.x, v.y, t.x, t.y)) return 2;
    return 0;
  }

  /** team: who made it; the other team hears it. 'all' = both teams. */
  noise(x, y, radius, kind, team, srcId) {
    const R = radius * this.W.noise * (this.mask > 0 ? 0.5 : 1);
    for (const p of this.all) {
      if (p.role === team || p.id === srcId || p.state === 'dead') continue;
      const d = dist(x, y, p.x, p.y);
      if (d > R * (p.listen ? 1.4 : 1)) continue;
      const err = d * 0.22 * this.W.fuzz * (p.listen ? 0.5 : 1) * Math.random(), a = Math.random() * 6.28;
      const n = { x: Math.round(x + Math.cos(a) * err), y: Math.round(y + Math.sin(a) * err), k: kind, v: r2(1 - d / (R * 1.4)), t: this.time };
      p.noises.push(n);
      p.heard = n; // newest noise, read by bots
    }
    const src = this.players.get(srcId);
    if (src) src.loud = Math.max(src.loud, radius);
  }

  // ---------- actions ----------
  onEvent(p, e) {
    if (p.state === 'dead') { if (e === 'action') p.spec++; return; }
    if (p.role === 'hunter') {
      if (e === 'light') p.light = !p.light;
      if (e === 'listen') p.listen = !p.listen;
      if (p.frozen) return;
      if (e === 'fire') this.fire(p);
      if (e === 'reload') this.startReload(p);
      if (e === 'sensor' && p.sensorCd <= 0) { p.sensorCd = C.SENSOR_CD; p.sensorT = C.SENSOR_TIME; }
      if (e === 'action') this.hunterAction(p);
      return;
    }
    if (e === 'ping' && p.pingCd <= 0) {
      p.pingCd = C.PING_CD;
      for (const q of this.survivors) q.pings.push({ x: Math.round(p.x), y: Math.round(p.y), id: p.id, t: this.time, d: p.state === 'downed' ? 1 : 0 });
    }
    if (p.state !== 'alive') return;
    if (e === 'action') this.toggleHide(p);
    if (e === 'throw' && p.stones > 0 && !p.hidden) {
      p.stones--;
      const d = Math.max(0, castRay(this.map, p.x, p.y, p.aim, C.STONE_DIST, true) - 4);
      this.stones.push({ x: p.x + Math.cos(p.aim) * d, y: p.y + Math.sin(p.aim) * d, t: C.STONE_TIME });
      const ev = { k: 'stone', x: r1(p.x), y: r1(p.y), tx: Math.round(p.x + Math.cos(p.aim) * d), ty: Math.round(p.y + Math.sin(p.aim) * d) };
      this.tell(this.all.filter((q) => q === p || this.sees(q, p) === 1), ev);
    }
  }

  nearestHide(p) {
    let best = null, bd = C.HIDE_REACH;
    for (const h of this.map.hides) {
      if (this.hideOcc.has(h.i)) continue;
      const d = dist(p.x, p.y, (h.x + 0.5) * TILE, (h.y + 0.5) * TILE);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }
  toggleHide(p) {
    if (p.hideCd > 0) return;
    if (p.hidden) { this.leaveHide(p); this.noise(p.x, p.y, C.N_HIDE, 'hide', 'survivor', p.id); return; }
    const h = p.exposed > 0 ? null : this.nearestHide(p);
    if (!h || this.survivors.some((s) => s !== p && s.state === 'downed' && dist(s.x, s.y, p.x, p.y) < C.TOUCH_REACH)) return;
    p.hidden = true; p.hideIdx = h.i; this.hideOcc.set(h.i, p.id);
    p.x = (h.x + 0.5) * TILE; p.y = (h.y + 0.5) * TILE; p.hideCd = C.HIDE_CD;
    this.noise(p.x, p.y, C.N_HIDE, 'hide', 'survivor', p.id);
  }
  leaveHide(p) {
    if (!p.hidden) return;
    const f = freeNeighbor(this.map, p.hideIdx % this.map.w, (p.hideIdx / this.map.w) | 0);
    if (f) { p.x = f.x; p.y = f.y; }
    this.hideOcc.delete(p.hideIdx); p.hidden = false; p.hideIdx = -1; p.hideCd = C.HIDE_CD;
  }
  expose(p, by) {
    this.leaveHide(p);
    p.exposed = C.EXPOSED_TIME; p.concealed = false; p.dwell = 0;
    p.events.push({ k: 'found' }); if (by) by.events.push({ k: 'found' });
  }
  hunterAction(p) {
    if (p.searchCd > 0) return;
    const near = this.survivors.filter((s) => s.state !== 'dead' && dist(s.x, s.y, p.x, p.y) <= C.SEARCH_REACH && (s.hidden || hasLOS(this.map, p.x, p.y, s.x, s.y)))
      .sort((a, b) => dist(a.x, a.y, p.x, p.y) - dist(b.x, b.y, p.x, p.y));
    if (near.some((s) => s.state === 'downed')) return; // holding the button finishes them
    p.searchCd = C.SEARCH_CD;
    const open = near.find((s) => !s.concealed && dist(s.x, s.y, p.x, p.y) <= C.TOUCH_REACH);
    if (open) return this.down(open, p);
    this.noise(p.x, p.y, 90, 'search', 'hunter', p.id);
    const hid = near.find((s) => s.concealed);
    if (hid) this.expose(hid, p); else p.events.push({ k: 'nothing' });
  }
  startReload(p) { if (!p.reload && p.ammo < C.MAG && p.reserve > 0) { p.reload = C.RELOAD; p.events.push({ k: 'reload' }); } }
  fire(p) {
    if (p.fireCd > 0 || p.reload > 0) return;
    if (p.ammo <= 0) { if (p.reserve > 0) this.startReload(p); else { p.events.push({ k: 'empty' }); p.fireCd = 0.3; } return; }
    p.ammo--; p.fireCd = C.FIRE_CD;
    const a = p.aim + (Math.random() * 2 - 1) * C.SPREAD, ca = Math.cos(a), sa = Math.sin(a);
    let len = castRay(this.map, p.x, p.y, a, C.GUN_RANGE, true), hit = null;
    for (const s of this.survivors) {
      if (s.state !== 'alive' || s.hidden) continue;
      const dx = s.x - p.x, dy = s.y - p.y, along = dx * ca + dy * sa;
      if (along > 0 && along < len && Math.abs(dx * sa - dy * ca) < C.R_SURV + 2) { len = along; hit = s; }
    }
    const ev = { k: 'shot', x: Math.round(p.x), y: Math.round(p.y), a: r2(a), d: Math.round(len), hit: !!hit };
    this.tell(this.all.filter((q) => q === p || this.sees(q, p)), ev);
    this.noise(p.x, p.y, C.N_SHOT, 'shot', 'hunter', p.id);
    for (const s of this.survivors) s.flares.push({ x: Math.round(p.x), y: Math.round(p.y), t: this.time }); // a gunshot gives the hunter away
    if (hit) this.down(hit, p);
    if (p.ammo === 0) this.startReload(p);
  }
  down(s, by) {
    this.leaveHide(s);
    s.state = 'downed'; s.bleed = C.BLEED; s.revive = 0; s.finish = 0; s.exposed = C.EXPOSED_TIME; s.concealed = false; s.lastHit = by.id; s.leaveBe = undefined;
    s.events.push({ k: 'hurt' });
    this.say(`${s.name} is down!`);
  }
  kill(s) {
    s.state = 'dead'; s.bleed = 0; this.kills++;
    const by = this.players.get(s.lastHit); if (by) by.stats.kills++;
    this.say(`${s.name} was eliminated`);
    s.events.push({ k: 'dead' });
    this.tell(this.hunters, { k: 'kill' });
  }

  // ---------- tick ----------
  tick() {
    if (this.over) return;
    const dt = C.DT;
    this.time += dt; this.tickNo++;
    this.flash = Math.max(0, this.flash - dt); this.mask = Math.max(0, this.mask - dt);
    if (this.weatherId === 'storm' && this.time > this.nextFlash) {
      this.flash = 0.4; this.mask = 2; this.nextFlash = this.time + 8 + Math.random() * 8;
      this.tell(this.all, { k: 'thunder' });
    }
    for (const p of this.all) {
      for (const k of ['exposed', 'reload', 'fireCd', 'sensorCd', 'sensorT', 'searchCd', 'hideCd', 'pingCd']) {
        if (p[k] > 0) {
          p[k] = Math.max(0, p[k] - dt);
          if (k === 'reload' && p.reload === 0) { const n = Math.min(C.MAG - p.ammo, p.reserve); p.ammo += n; p.reserve -= n; }
        }
      }
      p.loud = Math.max(0, p.loud - 320 * dt);
      p.touched = Math.max(0, p.touched - dt);
      p.frozen = p.role === 'hunter' && this.headStart > 0;
      if (p.state === 'dead') { for (const q of p.queue) { p.ack = q.s; for (const e of q.ev) this.onEvent(p, e); } p.queue.length = 0; continue; }
      const x0 = p.x, y0 = p.y;
      if (p.bot) this.step(p, botThink(this, p, dt), dt);
      else {
        // One input per tick; unused ticks are banked, so a laggy client can catch up but never move faster.
        p.credit = Math.min(8, p.credit + 1);
        while (p.queue.length && p.credit > 0 && p.state !== 'dead') { p.credit--; const q = p.queue.shift(); p.ack = q.s; this.step(p, q, dt); }
      }
      p.stillT = dist(x0, y0, p.x, p.y) > 0.3 ? 0 : p.stillT + dt;
    }
    this.doors(dt);
    this.stealth(dt);
    this.touch(dt);
    for (const s of this.stones) { s.t -= dt; if (s.t <= 0) this.noise(s.x, s.y, C.N_STONE, 'stone', 'survivor', -1); }
    this.stones = this.stones.filter((s) => s.t > 0);
    const life = this.W.printLife;
    if (this.tickNo % 15 === 0) this.prints = this.prints.filter((f) => this.time - f.t < life);
    if (this.kills >= this.objective) this.finishRound('hunters', `Objective complete: ${this.kills} of ${this.objective} eliminated`);
    else if (this.time >= this.roundTime) this.finishRound('survivors', `Time is up: only ${this.kills} of ${this.objective} eliminated`);
  }
  finishRound(winner, reason) {
    for (const s of this.survivors) s.stats.survived = s.state === 'alive';
    this.over = { winner, reason };
  }

  step(p, input, dt) {
    p.input = input;
    if (Number.isFinite(input.aim)) p.aim = input.aim;
    const x0 = p.x, y0 = p.y;
    stepMove(this.map, p, input, dt);
    for (const e of input.ev) this.onEvent(p, e);
    if (p.moved <= 0 || p.state !== 'alive') { if (p.state === 'downed' && p.moved > 0) this.print(p, x0, y0); return; }
    const tile = tileAtPx(this.map, p.x, p.y), surf = SURFACE[surfaceOf(tile)];
    p.stride += p.moved;
    if (p.stride >= C.STRIDE) {
      p.stride = 0;
      const sneaky = p.role === 'hunter' ? p.listen : input.snk;
      if (!sneaky) {
        if (tile === T.GLASS) this.noise(p.x, p.y, C.N_GLASS, 'glass', p.role, p.id);
        else if (p.role === 'hunter') this.noise(p.x, p.y, C.N_HUNTER * surf.noise, 'step', 'hunter', p.id);
        else {
          const r = (p.sprinting ? C.N_SPRINT : C.N_WALK) * surf.noise;
          if (tile === T.BUSH) this.noise(p.x, p.y, Math.max(r, C.N_BUSH), 'rustle', 'survivor', p.id);
          else this.noise(p.x, p.y, r, p.sprinting ? 'run' : 'step', 'survivor', p.id);
        }
      }
    }
    if (p.role === 'survivor') this.print(p, x0, y0);
  }
  print(p, x0, y0) {
    p.printD += p.moved;
    if (p.printD < 26) return;
    p.printD = 0;
    if (SURFACE[surfaceOf(tileAtPx(this.map, p.x, p.y))].prints || p.state === 'downed')
      this.prints.push({ x: Math.round(p.x), y: Math.round(p.y), a: r2(Math.atan2(p.y - y0, p.x - x0)), t: this.time, b: p.state === 'downed' ? 1 : 0 });
  }
  doors(dt) {
    for (const d of this.map.doorList) {
      const cx = (d.x + 0.5) * TILE, cy = (d.y + 0.5) * TILE;
      let who = null;
      for (const p of this.all) if (p.state !== 'dead' && Math.abs(p.x - cx) < 30 && Math.abs(p.y - cy) < 30 && !p.frozen) { who = p; break; }
      if (who) {
        if (!this.map.open[d.i]) {
          const quiet = who.role === 'hunter' ? who.listen : who.input.snk;
          this.noise(cx, cy, C.N_DOOR * (quiet ? 0.35 : 1), 'door', 'all', who.id);
          this.map.open[d.i] = 1;
        }
        this.doorT.set(d.i, 1.5);
      } else if (this.map.open[d.i]) {
        const t = this.doorT.get(d.i) - dt;
        if (t <= 0) this.map.open[d.i] = 0;
        this.doorT.set(d.i, t);
      }
    }
  }
  stealth(dt) {
    for (const s of this.survivors) {
      if (s.state !== 'alive') { s.concealed = false; continue; }
      const bush = tileAtPx(this.map, s.x, s.y) === T.BUSH && !s.sprinting && (s.stillT > 0.25 || s.input.snk);
      s.concealed = s.exposed <= 0 && (s.hidden || bush);
      s.inBush = bush;
      if (!s.concealed || s.hidden) { s.dwell = 0; continue; } // lockers must be searched by hand
      let lit = false;
      for (const h of this.hunters) {
        if (h.frozen) continue;
        const d = dist(h.x, h.y, s.x, s.y);
        if (d < C.BUMP) { this.expose(s, h); lit = true; break; }
        if (h.light && d <= C.DWELL_RANGE && angDiff(Math.atan2(s.y - h.y, s.x - h.x), h.aim) <= C.CONE_HALF && hasLOS(this.map, h.x, h.y, s.x, s.y)) lit = true;
      }
      if (!s.concealed) continue;
      s.dwell = Math.max(0, s.dwell + (lit ? dt : -dt * 0.5));
      if (s.dwell >= C.DWELL_TIME) this.expose(s, this.hunters.find((h) => dist(h.x, h.y, s.x, s.y) < 80));
    }
  }
  /** Held-button contact actions: revive and finish, plus bleeding out. */
  touch(dt) {
    for (const s of this.survivors) {
      if (s.state !== 'downed') continue;
      const close = (p) => dist(p.x, p.y, s.x, s.y) <= C.TOUCH_REACH && hasLOS(this.map, p.x, p.y, s.x, s.y);
      const friend = this.survivors.find((p) => p !== s && p.state === 'alive' && !p.hidden && p.input.act && close(p));
      const foe = this.hunters.find((p) => !p.frozen && p.input.act && close(p));
      s.finish = foe ? s.finish + dt / C.FINISH_TIME : Math.max(0, s.finish - dt);
      if (s.finish >= 1) { s.lastHit = foe.id; this.kill(s); continue; }
      if (friend && !foe) {
        s.revive += dt / C.REVIVE_TIME; friend.touched = 0.2; friend.touchProg = s.revive;
        if (s.revive >= 1) { s.state = 'alive'; s.bleed = 0; s.stam = Math.max(s.stam, 60); s.lock = false; friend.stats.revives++; this.say(`${friend.name} revived ${s.name}`); }
      } else {
        s.revive = Math.max(0, s.revive - dt / 2);
        s.bleed -= dt;
        if (s.bleed <= 0) this.kill(s);
      }
      if (foe) { foe.touched = 0.2; foe.touchProg = s.finish; }
    }
  }

  // ---------- snapshots ----------
  snapshotFor(id) {
    const self = this.players.get(id);
    if (!self) return null;
    let v = self;
    if (self.state === 'dead') {
      const list = this.survivors.filter((s) => s.state !== 'dead');
      if (list.length) v = list[self.spec % list.length];
    }
    const e = [];
    for (const t of this.all) {
      const s = this.sees(v, t);
      if (!s) continue;
      e.push({
        i: t.id, x: r1(t.x), y: r1(t.y), a: r2(t.aim),
        f: (t.light ? 1 : 0) | (t.state === 'downed' ? 2 : 0) | (s === 2 ? 4 : 0) | (t.concealed ? 8 : 0) | (t.moved > 0 && t.stillT < 0.1 ? 16 : 0),
        ...(t.state === 'downed' ? { b: r1(t.bleed), rv: r2(t.revive), fn: r2(t.finish) } : null),
      });
    }
    const me = {
      i: v.id, x: r2(v.x), y: r2(v.y), a: r2(v.aim), st: v.state, stam: r2(v.stam), lock: v.lock, delay: r2(v.delay), hid: v.hidden, con: v.concealed,
      exp: r1(v.exposed), fr: v.frozen, loud: Math.round(v.loud), tp: v.touched > 0 ? r2(v.touchProg) : 0, dw: r2(v.dwell / C.DWELL_TIME),
    };
    if (v.state === 'downed') Object.assign(me, { bleed: r1(v.bleed), rv: r2(v.revive) });
    if (v.role === 'hunter') Object.assign(me, { am: v.ammo, rs: v.reserve, rl: r1(v.reload), sc: r1(v.sensorCd), li: v.listen, lt: v.light });
    else Object.assign(me, { stn: v.stones, nh: !!(v.state === 'alive' && !v.hidden && this.nearestHide(v)) });
    const out = {
      t: 's', T: this.tickNo, k: self.ack, tm: r1(this.left), hs: r1(this.headStart), kl: this.kills, me, e,
      od: this.map.doorList.filter((d) => this.map.open[d.i]).map((d) => d.i),
      st: this.all.map((p) => (p.state === 'alive' ? 0 : p.state === 'downed' ? 1 : 2)),
    };
    if (v !== self) out.spec = v.id;
    if (self.state === 'dead') out.dead = 1;
    if (this.flash > 0) out.lf = r2(this.flash);
    if (v.noises.length) out.n = v.noises.map(({ x, y, k, v: vol }) => ({ x, y, k, v: vol }));
    if (self.events.length) out.ev = self.events.splice(0);
    if (v.role === 'hunter') {
      out.fp = [];
      for (const f of this.prints) if (this.inView(v, f.x, f.y)) out.fp.push([f.x, f.y, f.a, r2(1 - (this.time - f.t) / this.W.printLife), f.b]);
      if (v.sensorT > 0) {
        out.bl = this.survivors.filter((s) => s.state !== 'dead' && s.stillT < 0.4 && dist(s.x, s.y, v.x, v.y) < C.SENSOR_RANGE)
          .map((s) => [Math.round(s.x + Math.random() * 24 - 12), Math.round(s.y + Math.random() * 24 - 12)]);
      }
    } else {
      v.pings = v.pings.filter((q) => this.time - q.t < C.PING_LIFE);
      v.flares = v.flares.filter((q) => this.time - q.t < 2);
      if (v.pings.length) out.pg = v.pings.map((q) => [q.x, q.y, q.id, q.d]);
      if (v.flares.length) out.fl = v.flares.map((q) => [q.x, q.y]);
    }
    return out;
  }
  /** Call once after every client has its snapshot. */
  endSnapshots() { for (const p of this.all) p.noises.length = 0; }
}
