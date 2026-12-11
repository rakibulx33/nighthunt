import { TILE, T, C } from '../shared/constants.js';
import { angDiff, collides, dist, hasLOS, tileAt } from '../shared/util.js';
import { findPath } from '../shared/path.js';
import { holdTarget } from './missions.js';

// Bots learn only what game.sees() and their noise queue tell them, the same as a human client.

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const centre = (h) => ({ x: (h.x + 0.5) * TILE, y: (h.y + 0.5) * TILE });

function brain(g, p) {
  if (!p.ai) p.ai = { path: null, goal: null, repath: 0, stuckT: 0, lx: p.x, ly: p.y, seenT: 0, look: 0, heardT: -9, wait: 0, think: 0 };
  return p.ai;
}

/** Steer towards goal; returns true on arrival. */
function go(g, p, ai, out, goal, dt, reach = 14) {
  if (dist(p.x, p.y, goal.x, goal.y) <= reach) { ai.path = null; return true; }
  ai.repath -= dt;
  if (!ai.path || !ai.goal || dist(ai.goal.x, ai.goal.y, goal.x, goal.y) > 24 || ai.repath <= 0) {
    if (g.pathTick === g.tickNo) return false; // one path search per tick keeps frames even
    g.pathTick = g.tickNo;
    ai.goal = { x: goal.x, y: goal.y }; ai.repath = rand(1.2, 2);
    ai.path = findPath(g.map, p.x, p.y, goal.x, goal.y);
    if (!ai.path) { ai.fail = true; return false; }
  }
  while (ai.path.length && dist(p.x, p.y, ai.path[0].x, ai.path[0].y) < 9) ai.path.shift();
  // Skip ahead when the next point is in a clear straight line.
  if (ai.path.length > 1) {
    const b = ai.path[1], n = Math.ceil(dist(p.x, p.y, b.x, b.y) / 8);
    let ok = true;
    for (let i = 1; i <= n && ok; i++) if (collides(g.map, p.x + ((b.x - p.x) * i) / n, p.y + ((b.y - p.y) * i) / n, 11.5)) ok = false;
    if (ok) ai.path.shift();
  }
  const t = ai.path[0];
  if (!t) return true;
  const d = dist(p.x, p.y, t.x, t.y) || 1;
  out.mx = (t.x - p.x) / d; out.my = (t.y - p.y) / d;
  ai.stuckT += dt;
  if (ai.stuckT > 0.6) {
    if (dist(p.x, p.y, ai.lx, ai.ly) < 5 && !p.frozen) { ai.repath = 0; ai.jig = 0.3; ai.ja = Math.random() * 6.28; }
    ai.stuckT = 0; ai.lx = p.x; ai.ly = p.y;
  }
  if (ai.jig > 0) { ai.jig -= dt; out.mx = Math.cos(ai.ja); out.my = Math.sin(ai.ja); }
  return false;
}

function turn(p, want, rate) {
  let d = (want - p.aim) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
  return p.aim + Math.max(-rate, Math.min(rate, d));
}

export function botThink(g, p, dt) {
  const out = { mx: 0, my: 0, aim: p.aim, spr: 0, snk: 0, act: 0, ev: [] };
  const ai = brain(g, p);
  if (p.state === 'downed') return downed(g, p, ai, out, dt);
  return p.role === 'hunter' ? hunter(g, p, ai, out, dt) : survivor(g, p, ai, out, dt);
}

function downed(g, p, ai, out, dt) {
  const f = g.survivors.find((s) => s !== p && s.state === 'alive' && dist(s.x, s.y, p.x, p.y) < 260);
  if (f) go(g, p, ai, out, f, dt, 26);
  if (Math.random() < 0.2 * dt) out.ev.push('comm:1');
  return out;
}

function hunter(g, p, ai, out, dt) {
  if (p.frozen) return out;
  const skill = g.diff.skill;
  let target = null, td = Infinity, fallen = null;
  for (const s of g.survivors) {
    if (g.sees(p, s) !== 1) continue;
    const d = dist(p.x, p.y, s.x, s.y);
    if (s.state === 'downed') { if (s.leaveBe === undefined) s.leaveBe = Math.random() < 0.35; if (!s.leaveBe && (!fallen || d < dist(p.x, p.y, fallen.x, fallen.y))) fallen = s; } else if (d < td) { td = d; target = s; }
  }
  // Missions: sabotage a switch, seal the gate, pull up traps.
  const ht = !target && !fallen ? holdTarget(g, p) : null;
  if (ht && (ht.kind !== 'trap' || ai.safe === ht.t)) { out.act = 1; out.aim = turn(p, Math.atan2((ht.w || ht.t || g.exit).y - p.y, (ht.w || ht.t || g.exit).x - p.x), 6 * dt); return out; }
  if (!target && !fallen) {
    const vis = g.traps.find((t) => dist(p.x, p.y, t.x, t.y) <= C.TRAP_SEE && hasLOS(g.map, p.x, p.y, t.x, t.y));
    if (vis) {
      if (ai.tSeen !== vis.id) { ai.tSeen = vis.id; ai.tPlan = Math.random() < Math.min(0.9, 0.45 * skill); }
      if (ai.tPlan) {
        const a = Math.atan2(p.y - vis.y, p.x - vis.x), at = { x: vis.x + Math.cos(a) * 28, y: vis.y + Math.sin(a) * 28 };
        if (dist(p.x, p.y, at.x, at.y) < 12) ai.safe = vis; else { go(g, p, ai, out, at, dt, 10); out.aim = turn(p, Math.atan2(out.my, out.mx), 6 * dt); return out; }
      }
    }
    if (g.mi.stage === 'escape' && g.exit.locks > 0 && g.exit.lock <= 0 && g.survivors.some((s) => s.state === 'alive' && dist(s.x, s.y, g.exit.x, g.exit.y) < 240)) {
      if (go(g, p, ai, out, g.exit, dt, g.exit.r + 8)) { out.act = 1; out.mx = out.my = 0; }
      out.aim = turn(p, Math.atan2(g.exit.y - p.y, g.exit.x - p.x), 5 * dt);
      return out;
    }
  }
  if (p.heard && p.heard.t > ai.heardT) { ai.heardT = p.heard.t; const ignore = p.heard.k === 'machine' && Math.random() > 0.3 * skill; if (!target && !ignore) { ai.hunt = { x: p.heard.x, y: p.heard.y }; ai.huntT = 7; ai.look = 0; } }
  let want = out.aim;
  if (target) {
    ai.seenT += dt; ai.hunt = { x: target.x, y: target.y }; ai.huntT = 6; ai.look = 0;
    want = Math.atan2(target.y - p.y, target.x - p.x);
    if (td > 26) go(g, p, ai, out, target, dt, 22); else if (p.searchCd <= 0) out.ev.push('action');
    if (ai.seenT > 0.55 / skill && td < 300 && p.ammo > 0 && angDiff(want, p.aim) < 0.1 && Math.random() < 1.6 * skill * dt) {
      out.ev.push('fire'); ai.fired = true;
      want += rand(-0.12, 0.12);
    }
  } else {
    ai.seenT = Math.max(0, ai.seenT - dt);
    if (fallen) {
      if (dist(p.x, p.y, fallen.x, fallen.y) < 24) out.act = 1; else go(g, p, ai, out, fallen, dt, 20);
      want = Math.atan2(fallen.y - p.y, fallen.x - p.x);
    } else {
      if (p.ammo < C.MAG && p.reserve > 0 && !p.reload) out.ev.push('reload');
      if (g.mi.threat >= 3 && p.sensorCd <= 0 && Math.random() < 0.15 * dt) out.ev.push('sensor');
      if (p.sensorT > 0) {
        const b = g.survivors.find((s) => s.state === 'alive' && s.stillT < 0.4 && dist(s.x, s.y, p.x, p.y) < C.SENSOR_RANGE);
        if (b) { ai.hunt = { x: b.x, y: b.y }; ai.huntT = 5; }
      }
      if (!ai.hunt && Math.random() < 3 * dt) {
        let f = null;
        for (const q of g.prints) if (g.time - q.t < 6 && (!f || q.t > f.t) && g.inView(p, q.x, q.y)) f = q;
        if (f) { ai.hunt = { x: f.x, y: f.y }; ai.huntT = 4; }
      }
      ai.huntT = (ai.huntT || 0) - dt;
      if (ai.hunt && ai.huntT <= 0) ai.hunt = null;
      if (ai.look > 0) {
        ai.look -= dt; want = p.aim + dt * 2.6 * (ai.dir || 1);
        if (ai.look <= 0 && ai.trySearch) { ai.trySearch = false; out.ev.push('action'); }
      } else if (ai.hunt) {
        if (go(g, p, ai, out, ai.hunt, dt, 20)) {
          // Arrived at a clue: check a nearby hiding place, or look around.
          const near = cover(g, ai.hunt, 130).filter((h) => h !== ai.lastCheck);
          ai.hunt = null;
          if (near.length && Math.random() < 0.75) { ai.spot = pick(near); ai.lastCheck = ai.spot; } else { ai.look = rand(0.6, 1.4); ai.dir = Math.random() < 0.5 ? 1 : -1; }
        }
      } else {
        if (!ai.spot) {
          const live = g.sw.filter((w) => !w.done);
          const r = Math.random();
          if (g.mi.stage === 'escape' && r < 0.5) ai.spot = { x: g.exit.x, y: g.exit.y, guard: true };
          else if (g.mi.stage === 'power' && live.length && r < 0.55) { const w = live.find((x) => x.hot > 0) || pick(live); ai.spot = { x: w.x, y: w.y - 24, sw: true }; }
          else ai.spot = Math.random() < 0.6 ? pick(cover(g, pick(g.map.spawns), 220).concat(g.map.spawns)) : pick(g.map.spawns);
        }
        if (go(g, p, ai, out, ai.spot, dt, ai.spot.hide ? 34 : 18) || ai.fail) {
          ai.trySearch = !ai.fail && ai.spot.hide; ai.fail = false; ai.spot = null; ai.look = rand(0.4, 1.1); ai.dir = Math.random() < 0.5 ? 1 : -1;
        }
      }
      if (out.mx || out.my) want = Math.atan2(out.my, out.mx) + Math.sin(g.time * 1.7 + p.id) * 0.5;
    }
  }
  out.aim = turn(p, want, 4.2 * dt);
  if (ai.fired) { ai.fired = false; out.aim += rand(-0.2, 0.2) / skill; } // the shot goes where the muzzle was, not where he meant
  return out;
}

/** Hiding places near a point: lockers plus bush tiles. */
function cover(g, at, range) {
  const m = g.map, out = [];
  for (const h of m.hides) { const c = centre(h); if (dist(c.x, c.y, at.x, at.y) < range) out.push({ ...c, hide: true, h }); }
  const tx = Math.floor(at.x / TILE), ty = Math.floor(at.y / TILE), n = Math.ceil(range / TILE);
  for (let y = ty - n; y <= ty + n; y++) for (let x = tx - n; x <= tx + n; x++) {
    if (tileAt(m, x, y) === T.BUSH) { const c = centre({ x, y }); if (dist(c.x, c.y, at.x, at.y) < range) out.push({ ...c, hide: true }); }
  }
  return out;
}

function survivor(g, p, ai, out, dt) {
  let foe = null, fd = Infinity;
  for (const h of g.hunters) if (g.sees(p, h)) { const d = dist(p.x, p.y, h.x, h.y); if (d < fd) { fd = d; foe = h; } }
  if (foe) { ai.danger = 3; ai.dx = foe.x; ai.dy = foe.y; } else if (p.heard && p.heard.t > ai.heardT && p.heard.k !== 'door') { ai.heardT = p.heard.t; ai.danger = 2; ai.dx = p.heard.x; ai.dy = p.heard.y; }
  ai.danger = Math.max(0, (ai.danger || 0) - dt);

  const lit = foe && angDiff(Math.atan2(p.y - foe.y, p.x - foe.x), foe.aim) < C.CONE_HALF * 1.15;
  const spotted = foe && !p.concealed && (p.exposed > 0 || fd < 130 || (lit && fd < 330));

  // Once the gate is open and this bot's nerve has come, it heads for the light (sneaking while a hunter is known to be near).
  const stage = g.mi.stage;
  if (ai.goAt === undefined) ai.goAt = rand(0, 4);
  const bold = g.exit.open && g.mi.stage === 'escape' && g.time - g.mi.escapeAt >= ai.goAt;
  const pal = ai.danger <= 0 && g.survivors.find((s) => s.state === 'downed' && dist(s.x, s.y, p.x, p.y) < 450 && s.bleed > 3);
  if (!pal && (p.hidden || (p.concealed && !spotted))) {
    ai.flee = null;
    ai.wait -= dt;
    if (bold && ai.danger <= 0) ai.wait = 0;
    if (ai.danger <= 0 && ai.wait > 4) ai.wait = 4;
    if (!p.hidden && foe && fd < 60 && p.dwell > 0.5) ai.wait = 0; // about to be found
    else if (ai.danger > 0 || ai.wait > 0) {
      if (foe && fd < 260 && fd > 110 && p.stones > 0 && !p.hidden && Math.random() < 0.12 * dt) { out.aim = Math.atan2(p.y - foe.y, p.x - foe.x) + rand(-1, 1); out.ev.push('throw'); }
      return out;
    } else if (ai.fresh) { ai.fresh = false; }
    if (ai.wait <= 0) { ai.wait = rand(14, 35); ai.spot = null; if (p.hidden) out.ev.push('action'); }
  }
  if (spotted) {
    if (!ai.flee || ai.fleeT <= 0 || dist(p.x, p.y, ai.flee.x, ai.flee.y) < 24) {
      let best = null, bs = -Infinity;
      for (let i = 0; i < 7; i++) {
        const c = Math.random() < 0.5 && g.map.hides.length ? centre(pick(g.map.hides)) : pick(g.map.spawns);
        const me = dist(c.x, c.y, p.x, p.y), away = angDiff(Math.atan2(c.y - p.y, c.x - p.x), Math.atan2(p.y - foe.y, p.x - foe.x));
        const s = dist(c.x, c.y, foe.x, foe.y) * 0.6 - me * 0.35 - away * 140;
        if (s > bs) { bs = s; best = c; }
      }
      ai.flee = best; ai.fleeT = rand(2, 4); ai.path = null;
    }
  }
  ai.fleeT = (ai.fleeT || 0) - dt;
  if (ai.flee && (ai.fleeT > 0 || spotted)) {
    if (go(g, p, ai, out, ai.flee, dt, 38) || ai.fail) { ai.flee = null; ai.fail = false; }
    out.spr = foe && fd < 320 ? 1 : 0;
    ai.spot = null;
    return face(p, out);
  }
  ai.flee = null;

  // Help a teammate who is down, if no hunter is known to be close.
  if (pal) {
    if (p.hidden) { out.ev.push('action'); return out; }
    if (dist(p.x, p.y, pal.x, pal.y) < 26 && hasLOS(g.map, p.x, p.y, pal.x, pal.y)) out.act = 1;
    else { go(g, p, ai, out, pal, dt, 22); out.spr = p.stam > 40 ? 1 : 0; }
    ai.spot = null;
    return face(p, out);
  }
  if (bold && !p.hidden) {
    go(g, p, ai, out, g.exit, dt, g.exit.r * 0.35);
    if (ai.fail) { ai.fail = false; ai.goAt = g.time + 3; }
    out.spr = foe && fd < 260 && p.stam > 25 ? 1 : 0;
    out.snk = !out.spr && ai.danger > 0 && !(foe && fd < 160) ? 1 : 0;
    return face(p, out);
  }
  if (p.setT > 0) { out.mx = out.my = 0; return out; }
  if (stage === 'power' && ai.danger <= 0 && !p.hidden) {
    const r = missionStep(g, p, ai, out, dt);
    if (r) return r;
  }
  if (!ai.spot) {
    const here = cover(g, p, 420).filter((c) => (!c.h || !g.hideOcc.has(c.h.i)) && (ai.danger <= 0 || dist(c.x, c.y, ai.dx, ai.dy) > 140) && c !== ai.lastSpot);
    ai.spot = here.length ? pick(here) : pick(g.map.spawns); ai.wait = rand(14, 35);
  }
  const arrived = go(g, p, ai, out, ai.spot, dt, ai.spot.h ? 40 : 7);
  if (ai.fail) { ai.fail = false; ai.spot = null; }
  if (arrived) {
    if (ai.spot.h) { if (p.hideCd <= 0 && p.exposed <= 0) { if (g.hideOcc.has(ai.spot.h.i)) ai.spot = null; else out.ev.push('action'); } }
    else if (!ai.spot.hide) ai.spot = null;
    out.mx = out.my = 0;
  }
  out.snk = ai.danger > 0 && !(foe && fd < 160) ? 1 : 0;
  return face(p, out);
}
function face(p, out) { if (out.mx || out.my) out.aim = Math.atan2(out.my, out.mx); return out; }

/** Survivor bots: fetch a trap crate (one bot per team), repair switches together, hit the surge check. */
function missionStep(g, p, ai, out, dt) {
  const mates = g.survivors, trapper = mates[mates.length - 1] === p;
  if (p.carry && ai.sw && dist(p.x, p.y, ai.sw.x, ai.sw.y) < 110 && !p.setT) { out.ev.push('trap'); return out; }
  if (trapper && !p.carry && g.time > 10) {
    const c = g.crates.filter((q) => !q.taken).sort((a, b) => dist(a.x, a.y, p.x, p.y) - dist(b.x, b.y, p.x, p.y))[0];
    if (c) { go(g, p, ai, out, c, dt, 16); if (ai.fail) ai.fail = false; return face(p, out); }
  }
  const open = g.sw.filter((w) => !w.done);
  if (!open.length) return null;
  if (!ai.sw || ai.sw.done) {
    let best = null, bs = Infinity;
    for (const w of open) {
      const crew = g.survivors.filter((q) => q !== p && q.repairing === w).length;
      const sc = dist(p.x, p.y, w.x, w.y) - (crew >= 1 && crew < 3 ? 260 : 0) + (crew >= 3 ? 500 : 0) - w.p * 180 + Math.random() * 120;
      if (sc < bs) { bs = sc; best = w; }
    }
    ai.sw = best; ai.path = null;
  }
  const w = ai.sw;
  if (dist(p.x, p.y, w.x, w.y) <= 24) {
    out.act = 1; out.mx = out.my = 0;
    if (p.skill) {
      if (ai.hitAt === undefined) ai.hitAt = Math.random() < 0.85 ? rand(C.SURGE_GREEN0 + 0.04, C.SURGE_GREEN1 - 0.06) : rand(1.0, 1.15);
      if (p.skill.t >= ai.hitAt) { out.ev.push('skill'); ai.hitAt = undefined; }
    } else ai.hitAt = undefined;
    return out;
  }
  go(g, p, ai, out, w, dt, 20);
  if (ai.fail) { ai.fail = false; ai.sw = null; }
  out.snk = ai.danger > 0 ? 1 : 0;
  return face(p, out);
}
