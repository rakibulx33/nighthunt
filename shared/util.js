import { TILE, T, C, solid } from './constants.js';

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.int = (lo, hi) => lo + Math.floor(f() * (hi - lo + 1));
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}

export const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export function angDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

export const tileAt = (m, tx, ty) => (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h ? T.WALL : m.tiles[ty * m.w + tx]);
export const tileAtPx = (m, x, y) => tileAt(m, Math.floor(x / TILE), Math.floor(y / TILE));

/** Circle against solid tiles. */
export function collides(m, x, y, r) {
  const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
  const y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!solid(tileAt(m, tx, ty))) continue;
      const cx = clamp(x, tx * TILE, tx * TILE + TILE), cy = clamp(y, ty * TILE, ty * TILE + TILE);
      if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) return true;
    }
  }
  return false;
}

export function moveCircle(m, x, y, dx, dy, r) {
  let nx = x + dx, ny = y + dy;
  if (!collides(m, nx, ny, r)) return { x: nx, y: ny };
  const okX = !collides(m, nx, y, r), okY = !collides(m, x, ny, r);
  if (okX && dx) return { x: nx, y };
  if (okY && dy) return { x, y: ny };
  // Rounding a corner: nudge sideways when pushing straight at an edge.
  const n = Math.max(Math.abs(dx), Math.abs(dy)) * 0.7;
  if (Math.abs(dx) > Math.abs(dy) * 2) {
    for (const s of [n, -n]) if (!collides(m, x, y + s, r) && !collides(m, nx, y + s * 5, r)) return { x, y: y + s };
  } else if (Math.abs(dy) > Math.abs(dx) * 2) {
    for (const s of [n, -n]) if (!collides(m, x + s, y, r) && !collides(m, x + s * 5, ny, r)) return { x: x + s, y };
  }
  return { x, y };
}

export function blocks(m, tx, ty, bullet) {
  const t = tileAt(m, tx, ty);
  if (t === T.WALL || t === T.TREE) return true;
  if (t === T.DOOR) return !m.open[ty * m.w + tx];
  return bullet ? t === T.HIDE || t === T.OBST : false;
}

/** Distance along a ray to the first blocking tile, capped at max. */
export function castRay(m, x, y, ang, max, bullet = false) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const ddx = dx ? Math.abs(TILE / dx) : Infinity, ddy = dy ? Math.abs(TILE / dy) : Infinity;
  let mx = dx ? ((dx > 0 ? (tx + 1) * TILE - x : x - tx * TILE) / Math.abs(dx)) : Infinity;
  let my = dy ? ((dy > 0 ? (ty + 1) * TILE - y : y - ty * TILE) / Math.abs(dy)) : Infinity;
  let d = 0;
  while (d < max) {
    if (mx < my) { d = mx; mx += ddx; tx += sx; } else { d = my; my += ddy; ty += sy; }
    if (d >= max) return max;
    if (blocks(m, tx, ty, bullet)) return d;
  }
  return max;
}

export function hasLOS(m, x0, y0, x1, y1) {
  const d = dist(x0, y0, x1, y1);
  if (d < 1) return true;
  return castRay(m, x0, y0, Math.atan2(y1 - y0, x1 - x0), d) >= d - 0.01;
}

/** Nearest open tile centre next to a tile (used when leaving a hide spot). */
export function freeNeighbor(m, tx, ty) {
  for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    if (!solid(tileAt(m, tx + dx, ty + dy))) return { x: (tx + dx + 0.5) * TILE, y: (ty + dy + 0.5) * TILE };
  }
  return null;
}

/**
 * One movement step, shared by the server and client prediction.
 * p: {x,y,role,state,hidden,frozen,listen,stam,lock,delay}; input: {mx,my,spr,snk}
 */
export function stepMove(m, p, input, dt) {
  let mx = input.mx || 0, my = input.my || 0;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const wants = len > 0.12 && !p.hidden && !p.frozen && p.state !== 'dead';
  let speed = 0, sprinting = false;
  if (wants) {
    if (p.state === 'downed') speed = C.SPD_CRAWL;
    else if (p.role === 'hunter') speed = p.listen ? C.SPD_LISTEN : C.SPD_HUNTER;
    else if (input.snk) speed = C.SPD_SNEAK;
    else if (input.spr && !p.lock && p.stam > 0) { speed = C.SPD_SPRINT; sprinting = true; } else speed = C.SPD_WALK;
    if (tileAtPx(m, p.x, p.y) === T.BUSH) speed *= C.BUSH_SLOW;
    speed *= p.spdMult || 1; // difficulty, perks, boosts: sent to the client so prediction matches
  }
  if (sprinting) {
    p.stam = Math.max(0, p.stam - C.STAM_DRAIN * dt);
    p.delay = C.STAM_DELAY;
    if (p.stam === 0) p.lock = true;
  } else {
    p.delay = Math.max(0, (p.delay || 0) - dt);
    if (p.delay === 0) p.stam = Math.min(100, p.stam + C.STAM_REGEN * (p.regenMult || 1) * dt);
    if (p.lock && p.stam >= C.STAM_UNLOCK) p.lock = false;
  }
  p.sprinting = sprinting;
  if (!speed) { p.moved = 0; return; }
  const n = moveCircle(m, p.x, p.y, mx * speed * dt, my * speed * dt, p.role === 'hunter' ? C.R_HUNTER : C.R_SURV);
  p.moved = dist(p.x, p.y, n.x, n.y);
  p.x = n.x; p.y = n.y;
}
