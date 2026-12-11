import { TILE, C, gone } from '../shared/constants.js';
import { collides, dist, hasLOS } from '../shared/util.js';

/*
 * The round's missions, on top of Game's movement and stealth.
 *   Survivors: repair the power switches together -> the gate powers up -> at least `need` escape.
 *              Optional shortcut: lure the hunter into traps; enough snares knock him out and open the gate.
 *   Hunter:    corrupt switches, hunt survivors, disarm traps, and lock the gate down.
 * Stage: 'power' -> 'gate' (siren countdown) -> 'escape' (gate open).
 */
const r2 = (v) => Math.round(v * 100) / 100;
const rand = (a, b) => a + Math.random() * (b - a);
export const STAGES = ['power', 'gate', 'escape'];

export function initMissions(g) {
  const d = g.diff, ex = g.exit, base = g.hunters[0];
  // Switches: spread over the map, away from the gate and from the hunter's start where possible.
  let cand = g.map.switches.filter((s) => dist(s.x, s.y, ex.x, ex.y) > 6 * TILE && (!base || dist(s.x, s.y, base.x, base.y) > 8 * TILE));
  if (cand.length < d.switches) cand = g.map.switches.filter((s) => dist(s.x, s.y, ex.x, ex.y) > 4 * TILE);
  if (cand.length < d.switches) cand = g.map.switches.slice();
  cand = cand.slice().sort(() => Math.random() - 0.5);
  g.sw = cand.slice(0, d.switches).map((s, i) => ({ i, x: s.x, y: s.y, p: 0, done: false, n: 0, hot: 0, noiseT: 0 }));
  g.crates = g.map.traps.slice(0, 3).map((c) => ({ x: c.x, y: c.y, taken: false }));
  g.traps = []; g.trapId = 0;
  g.mi = { escapeAt: 0, stage: 'power', seq: 0, snares: 0, threat: 0, corrupts: 0, downs: 0, boost: 0, enraged: 0, lastProgress: 0, scentT: C.STALL_EVERY, switches: 0 };
  for (const p of g.all) { p.spdMult = p.role === 'hunter' ? d.hSpd : 1; p.regenMult = 1; }
}

const alive = (s) => s.state === 'alive';

/** Everything mission-related, once per tick, after movement. */
export function tickMissions(g, dt) {
  const m = g.mi;
  repair(g, dt);
  traps(g, dt);
  hunterHolds(g, dt);
  // gate sequence: the siren has sounded; the gate opens when it runs out
  if (m.stage === 'gate') {
    m.seq -= dt;
    if (m.seq <= 0) { m.stage = 'escape'; m.escapeAt = g.time; g.tell(g.all, { k: 'siren' }); g.say('The gate is open'); }
  }
  g.exit.open = m.stage === 'escape' && g.exit.lock <= 0;
  if (g.exit.lock > 0) { g.exit.lock -= dt; if (g.exit.lock <= 0 && m.stage === 'escape') g.tell(g.all, { k: 'siren' }); }
  director(g, dt);
}

function startGate(g, seq) {
  const m = g.mi;
  if (m.stage === 'power') { m.stage = 'gate'; m.seq = seq; g.tell(g.all, { k: 'power' }); g.say('Power restored. The gate is charging'); } else if (m.stage === 'gate') m.seq = Math.min(m.seq, seq);
}

// ---------- switches ----------
function repair(g, dt) {
  for (const w of g.sw) { w.n = 0; w.hot = Math.max(0, w.hot - dt); }
  const crews = new Map();
  for (const s of g.survivors) {
    s.repairing = null;
    if (g.mi.stage !== 'power' || !alive(s) || s.hidden || !s.input.act || s.setT > 0) { s.skill = null; continue; }
    if (g.survivors.some((q) => q !== s && q.state === 'downed' && dist(q.x, q.y, s.x, s.y) <= C.TOUCH_REACH)) continue; // reviving comes first
    const w = g.sw.find((x) => !x.done && dist(s.x, s.y, x.x, x.y) <= C.SW_R);
    if (!w) { s.skill = null; continue; }
    s.repairing = w; (crews.get(w) || crews.set(w, []).get(w)).push(s);
  }
  for (const [w, crew] of crews) {
    const rate = C.REPAIR_TEAM[Math.min(3, crew.length)] / g.diff.repair;
    if (!w.hot) g.tell(g.hunters, { k: 'flare', x: Math.round(w.x), y: Math.round(w.y) }); // starting up gives you away
    w.hot = C.FLARE_LIFE; w.n = crew.length;
    w.p = Math.min(1, w.p + rate * dt); g.mi.lastProgress = g.time;
    for (const s of crew) s.stats.repair += (rate * dt) / crew.length;
    w.noiseT -= dt;
    if (w.noiseT <= 0) { w.noiseT = C.REPAIR_NOISE_EVERY; g.noise(w.x, w.y, C.N_REPAIR, 'machine', 'survivor', -1); }
    for (const s of crew) surge(g, s, w, dt);
    if (w.p >= 1) {
      w.done = true; g.mi.switches++;
      g.tell(g.all, { k: 'switch', i: w.i, x: Math.round(w.x), y: Math.round(w.y) });
      g.tell(g.hunters, { k: 'flare', x: Math.round(w.x), y: Math.round(w.y) });
      g.say(`Power ${g.mi.switches} of ${g.sw.length} restored`);
      if (g.sw.every((x) => x.done)) startGate(g, C.GATE_SEQ);
    }
  }
}

/** A tap-on-green check while repairing. A miss bangs the machine and costs progress. */
function surge(g, s, w, dt) {
  if (!s.skill) {
    s.skillAt = (s.skillAt ?? rand(C.SURGE_MIN, C.SURGE_MAX)) - dt;
    if (s.skillAt <= 0) { s.skill = { t: 0 }; s.skillAt = undefined; }
    return;
  }
  s.skill.t += dt;
  if (s.skill.t > C.SURGE_END) surgeResult(g, s, w, false);
}
export function surgeResult(g, s, w, ok) {
  s.skill = null; s.skillAt = rand(C.SURGE_MIN, C.SURGE_MAX);
  s.events.push({ k: 'sk', ok: ok ? 1 : 0 });
  if (ok || !w) return;
  w.p = Math.max(0, w.p - C.SURGE_COST);
  g.noise(w.x, w.y, C.N_BANG, 'bang', 'survivor', -1);
  g.tell(g.hunters, { k: 'flare', x: Math.round(w.x), y: Math.round(w.y) });
}

// ---------- traps ----------
function traps(g, dt) {
  const m = g.mi;
  for (const s of g.survivors) {
    if (!alive(s) || s.hidden) { s.setT = 0; continue; }
    if (!s.carry) for (const c of g.crates) if (!c.taken && dist(s.x, s.y, c.x, c.y) <= C.PICK_R) { c.taken = true; s.carry = 1; s.events.push({ k: 'pick' }); break; }
    if (s.setT > 0) {
      if (s.moved > 0 || !s.carry) { s.setT = 0; continue; }
      s.setT -= dt; s.touched = 0.2; s.touchProg = 1 - s.setT / C.SET_TIME;
      if (s.setT <= 0) {
        s.setT = 0; s.carry = 0; g.traps.push({ id: ++g.trapId, x: s.x, y: s.y, by: s.id });
        g.noise(s.x, s.y, 60, 'set', 'survivor', s.id); s.events.push({ k: 'placed' });
      }
    }
  }
  for (const h of g.hunters) {
    h.snare = Math.max(0, (h.snare || 0) - dt);
    if (h.ko > 0) { h.ko -= dt; if (h.ko <= 0) { h.ko = 0; m.enraged = C.ENRAGED_TIME; g.tell(g.all, { k: 'wake' }); g.say('The hunter is awake and enraged'); } }
    if (h.frozen || h.snare > 0 || h.ko > 0 || gone(h)) continue;
    const t = g.traps.find((q) => dist(h.x, h.y, q.x, q.y) <= C.SPRING_R);
    if (!t) continue;
    g.traps = g.traps.filter((q) => q !== t);
    h.snare = C.SNARE_TIME; m.snares++; m.lastProgress = g.time;
    const by = g.players.get(t.by); if (by) by.stats.traps++;
    g.tell(g.all, { k: 'snare', x: Math.round(t.x), y: Math.round(t.y) });
    g.noise(t.x, t.y, C.N_SNAP, 'snap', 'hunter', h.id);
    g.say(`${by ? by.name : 'A survivor'}'s trap caught the hunter`);
    if (m.snares >= g.diff.snares) knockout(g);
  }
  if (m.enraged > 0) m.enraged = Math.max(0, m.enraged - dt);
  if (m.boost > 0) m.boost = Math.max(0, m.boost - dt);
}
function knockout(g) {
  const m = g.mi;
  m.snares = 0; m.boost = C.BOOST_TIME;
  for (const h of g.hunters) { h.ko = C.KO_TIME; h.snare = 0; }
  g.tell(g.all, { k: 'ko' }); g.say('The hunter is knocked out!');
  startGate(g, C.GATE_SEQ_KO);
}

// ---------- the hunter's held actions ----------
/** What a held/tapped action button would do for this player right now, or null. */
export function holdTarget(g, p) {
  if (gone(p) || p.frozen) return null;
  if (p.role === 'survivor') {
    const w = g.mi.stage === 'power' && p.state === 'alive' && g.sw.find((x) => !x.done && dist(p.x, p.y, x.x, x.y) <= C.SW_R);
    return w ? { kind: 'repair', w } : null;
  }
  const ex = g.exit;
  if (g.mi.stage === 'escape' && ex.lock <= 0 && ex.locks > 0 && dist(p.x, p.y, ex.x, ex.y) <= ex.r + 14) return { kind: 'lock', need: C.LOCK_HOLD };
  const t = g.traps.find((q) => dist(p.x, p.y, q.x, q.y) <= 34);
  if (t) return { kind: 'trap', t, need: C.DISARM_TIME };
  if (g.mi.stage === 'power') { const w = g.sw.find((x) => x.p > 0 && dist(p.x, p.y, x.x, x.y) <= C.SW_R); if (w) return { kind: 'switch', w, need: C.CORRUPT_TIME }; }
  return null;
}

function hunterHolds(g, dt) {
  for (const h of g.hunters) {
    const target = h.input.act && !g.survivors.some((s) => s.state === 'downed' && dist(s.x, s.y, h.x, h.y) <= C.TOUCH_REACH) ? holdTarget(g, h) : null;
    if (!target) { h.holdT = Math.max(0, (h.holdT || 0) - dt * 2); continue; }
    if (h.holdKind !== target.kind) { h.holdKind = target.kind; h.holdT = 0; }
    h.holdT += dt; h.touched = 0.2; h.touchProg = h.holdT / target.need;
    if (h.holdT < target.need) continue;
    h.holdT = 0;
    if (target.kind === 'lock') {
      const ex = g.exit; ex.lock = C.LOCK_TIME; ex.locks--;
      for (const s of g.survivors) {
        if (!alive(s) || dist(s.x, s.y, ex.x, ex.y) > ex.r + 20) continue;
        const a = Math.atan2(s.y - ex.y, s.x - ex.x), nx = ex.x + Math.cos(a) * (ex.r + 36), ny = ex.y + Math.sin(a) * (ex.r + 36);
        if (!collides(g.map, nx, ny, C.R_SURV)) { s.x = nx; s.y = ny; }
        s.escapeT = 0;
      }
      g.tell(g.all, { k: 'lock' }); g.say('The hunter sealed the gate');
    } else if (target.kind === 'trap') {
      g.traps = g.traps.filter((q) => q !== target.t); h.stats.disarm = (h.stats.disarm || 0) + 1;
      g.noise(h.x, h.y, 80, 'search', 'hunter', h.id); h.events.push({ k: 'disarmed' });
    } else {
      const w = target.w; w.p = Math.max(0, w.p - C.CORRUPT_TAKE);
      if (w.done) { w.done = false; g.mi.switches = Math.max(0, g.mi.switches - 1); }
      g.mi.corrupts++; h.stats.corrupt++;
      g.noise(w.x, w.y, 200, 'spark', 'hunter', h.id);
      g.tell(g.all, { k: 'corrupt', x: Math.round(w.x), y: Math.round(w.y) }); g.say('A switch was sabotaged');
    }
  }
}

// ---------- the director: the game leans against whoever is winning ----------
function director(g, dt) {
  const m = g.mi;
  m.threat = Math.min(3, m.switches + (m.corrupts >= 2 ? 1 : 0) + (m.downs > 0 ? 1 : 0));
  const lost = g.survivors.filter((s) => s.state === 'dead').length;
  for (const h of g.hunters) h.spdMult = g.diff.hSpd * (1 + C.THREAT_SPD * m.threat) * (m.enraged > 0 ? C.ENRAGED_SPD : 1);
  for (const s of g.survivors) { s.spdMult = m.boost > 0 ? C.BOOST_SPD : 1; s.regenMult = 1 + C.ADRENALINE_REGEN * Math.min(2, lost); }
  if (m.stage !== 'escape' && g.time - m.lastProgress > C.STALL_TIME) { // nothing is happening: tip the hunter off
    m.scentT -= dt;
    if (m.scentT <= 0) {
      m.scentT = C.STALL_EVERY;
      const h = g.hunters[0], list = g.survivors.filter(alive).sort((a, b) => dist(a.x, a.y, h.x, h.y) - dist(b.x, b.y, h.x, h.y));
      if (h && list[0]) g.tell(g.hunters, { k: 'scent', x: Math.round(list[0].x + rand(-60, 60)), y: Math.round(list[0].y + rand(-60, 60)) });
    }
  }
}

// ---------- what a client is told ----------
export function missionSnapshot(g, v, out) {
  const m = g.mi, hunter = v.role === 'hunter';
  out.stg = STAGES.indexOf(m.stage); out.gt = m.stage === 'gate' ? r2(Math.max(0, m.seq)) : m.stage === 'escape' ? 0 : -1;
  out.sw = g.sw.map((w) => (hunter ? [w.done ? 1 : 0, w.hot > 0 ? 1 : 0] : [r2(w.p), w.done ? 1 : 0, w.n]));
  out.cr = g.crates.map((c) => (c.taken ? 1 : 0));
  out.tr = (hunter ? g.traps.filter((t) => dist(v.x, v.y, t.x, t.y) <= C.TRAP_SEE && hasLOS(g.map, v.x, v.y, t.x, t.y)) : g.traps).map((t) => [Math.round(t.x), Math.round(t.y)]);
  out.sn = [m.snares, g.diff.snares]; out.thr = m.threat; out.bo = r2(m.boost); out.en = r2(m.enraged);
  out.ko = r2(Math.max(0, ...g.hunters.map((h) => h.ko || 0))); out.lk = r2(Math.max(0, g.exit.lock)); out.lu = g.exit.locks;
  out.mc = [g.kills, m.downs, m.corrupts];
  if (!hunter) out.mt = g.survivors.filter((q) => q !== v && !gone(q)).map((q) => [q.id, Math.round(q.x / 4) * 4, Math.round(q.y / 4) * 4]); // teammates share their positions
}
