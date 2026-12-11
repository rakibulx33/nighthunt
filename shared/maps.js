import { TILE, T, MAPS, solid } from './constants.js';
import { rng, tileAt } from './util.js';

/*
 * Map layouts. Buildings come from a fixed per-map seed, so players can learn them.
 * Clutter (trees, bushes, hide spots, glass, spawns) comes from the round seed.
 * The same (id, seed) always gives the same map, so the server sends only those two values.
 */
const FLOORS = new Set([T.GRASS, T.WOOD, T.CONCRETE, T.METAL, T.DIRT]);

class B {
  constructor(w, h, floor, sSeed, rSeed) {
    this.w = w; this.h = h; this.tiles = new Uint8Array(w * h).fill(floor);
    this.S = rng(sSeed); this.R = rng(rSeed);
  }
  get(x, y) { return tileAt(this, x, y); }
  set(x, y, t) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.tiles[y * this.w + x] = t; }
  isFloor(x, y) { return FLOORS.has(this.get(x, y)); }
  rect(x, y, w, h, t) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, t); }
  ring(x, y, w, h, t) { for (let i = x; i < x + w; i++) { this.set(i, y, t); this.set(i, y + h - 1, t); } for (let j = y; j < y + h; j++) { this.set(x, j, t); this.set(x + w - 1, j, t); } }
  room(x, y, w, h, floor) { this.rect(x, y, w, h, floor); this.ring(x, y, w, h, T.WALL); }

  /** Doors on a straight wall line, only where both sides are floor. */
  doors(line, n = 1) {
    const cand = [];
    for (let k = line.a + 1; k < line.b; k++) {
      const x = line.v ? line.at : k, y = line.v ? k : line.at;
      const ok = line.v ? this.isFloor(x - 1, y) && this.isFloor(x + 1, y) && this.get(x, y - 1) === T.WALL && this.get(x, y + 1) === T.WALL
        : this.isFloor(x, y - 1) && this.isFloor(x, y + 1) && this.get(x - 1, y) === T.WALL && this.get(x + 1, y) === T.WALL;
      if (ok && this.get(x, y) === T.WALL) cand.push([x, y, k]);
    }
    const used = [];
    while (cand.length && n > 0) {
      const [x, y, k] = cand.splice(Math.floor(this.S() * cand.length), 1)[0];
      if (used.every((u) => Math.abs(u - k) > 4)) { this.set(x, y, T.DOOR); used.push(k); n--; }
    }
  }

  bsp(x, y, w, h, min, lines = []) {
    const canV = w >= min * 2 + 1, canH = h >= min * 2 + 1;
    if (!canV && !canH) return lines;
    const v = canV && (!canH || w > h || (w === h && this.S() < 0.5));
    if (v) {
      const at = this.S.int(x + min, x + w - min - 1);
      for (let j = y; j < y + h; j++) this.set(at, j, T.WALL);
      lines.push({ v: true, at, a: y - 1, b: y + h });
      this.bsp(x, y, at - x, h, min, lines); this.bsp(at + 1, y, x + w - at - 1, h, min, lines);
    } else {
      const at = this.S.int(y + min, y + h - min - 1);
      for (let i = x; i < x + w; i++) this.set(i, at, T.WALL);
      lines.push({ v: false, at, a: x - 1, b: x + w });
      this.bsp(x, y, w, at - y, min, lines); this.bsp(x, at + 1, w, y + h - at - 1, min, lines);
    }
    return lines;
  }
  /** A walled block of BSP rooms. sides: which outer walls get doors, e.g. {s:2,e:1}. */
  block(x, y, w, h, floor, min, sides) {
    this.room(x, y, w, h, floor);
    const lines = this.bsp(x + 1, y + 1, w - 2, h - 2, min);
    for (const l of lines) this.doors(l, l.b - l.a > 12 ? 2 : 1);
    const L = { n: { v: false, at: y, a: x, b: x + w - 1 }, s: { v: false, at: y + h - 1, a: x, b: x + w - 1 }, w: { v: true, at: x, a: y, b: y + h - 1 }, e: { v: true, at: x + w - 1, a: y, b: y + h - 1 } };
    for (const k of Object.keys(sides)) this.doors(L[k], sides[k]);
  }

  nearDoor(x, y, d = 1) { for (let j = -d; j <= d; j++) for (let i = -d; i <= d; i++) if (this.get(x + i, y + j) === T.DOOR) return true; return false; }
  /** Free-standing solids need a clear ring, so they can never cut off part of the map. */
  clearRing(x, y, w = 1, h = 1) {
    for (let j = y - 1; j <= y + h; j++) for (let i = x - 1; i <= x + w; i++) {
      const t = this.get(i, j);
      if (solid(t) || t === T.DOOR) return false;
      if (i >= x && j >= y && i < x + w && j < y + h && !FLOORS.has(t)) return false;
    }
    return true;
  }
  scatter(t, n, area, opt = {}) {
    const [ax, ay, aw, ah] = area || [1, 1, this.w - 2, this.h - 2];
    const w = opt.w || 1, h = opt.h || 1;
    for (let tries = n * 30; n > 0 && tries > 0; tries--) {
      const x = this.R.int(ax, ax + aw - w), y = this.R.int(ay, ay + ah - h);
      if (opt.on !== undefined && this.get(x, y) !== opt.on) continue;
      if (!this.clearRing(x, y, w, h)) continue;
      this.rect(x, y, w, h, t); n--;
    }
  }
  /** Walk-in cover (bushes outdoors, debris indoors). */
  cover(n, area, size, on) {
    const [ax, ay, aw, ah] = area || [1, 1, this.w - 2, this.h - 2];
    for (let tries = n * 20; n > 0 && tries > 0; tries--) {
      let x = this.R.int(ax, ax + aw - 1), y = this.R.int(ay, ay + ah - 1);
      if (!this.isFloor(x, y) || (on !== undefined && this.get(x, y) !== on)) continue;
      n--;
      for (let k = this.R.int(Math.ceil(size / 2), size); k > 0; k--) {
        if (this.isFloor(x, y) && (on === undefined || this.get(x, y) === on) && !this.nearDoor(x, y)) this.set(x, y, T.BUSH);
        if (this.R() < 0.5) x += this.R() < 0.5 ? 1 : -1; else y += this.R() < 0.5 ? 1 : -1;
      }
    }
  }
  /** Lockers, beds and closets against walls. */
  hides(n, area) {
    const [ax, ay, aw, ah] = area || [1, 1, this.w - 2, this.h - 2];
    const cand = [];
    for (let y = ay; y < ay + ah; y++) for (let x = ax; x < ax + aw; x++) if (this.isFloor(x, y)) cand.push([x, y]);
    const placed = [];
    for (let tries = 0; n > 0 && cand.length && tries < 6000; tries++) {
      const i = Math.floor(this.R() * cand.length), [x, y] = cand[i];
      cand[i] = cand[cand.length - 1]; cand.pop();
      const D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      const walls = D.filter(([dx, dy]) => this.get(x + dx, y + dy) === T.WALL);
      if (walls.length !== 1 || this.nearDoor(x, y, 2)) continue;
      const [wx, wy] = walls[0];
      let ok = true;
      for (let j = -1; j <= 1 && ok; j++) for (let k = -1; k <= 1; k++) {
        if ((!j && !k) || (wx && k === wx) || (wy && j === wy)) continue;
        if (solid(this.get(x + k, y + j))) { ok = false; break; }
      }
      if (!ok || placed.some(([px, py]) => Math.abs(px - x) + Math.abs(py - y) < 4)) continue;
      this.set(x, y, T.HIDE); placed.push([x, y]); n--;
    }
  }
  path(x, y, tx, ty, w, t) {
    for (let g = 0; g < 400 && (x !== tx || y !== ty); g++) {
      for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) if (this.get(x + i, y + j) === T.GRASS) this.set(x + i, y + j, t);
      const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
      if (this.S() < 0.25) { if (this.S() < 0.5) x += this.S() < 0.5 ? 1 : -1; else y += this.S() < 0.5 ? 1 : -1; } else if (dx && (!dy || this.S() < Math.abs(tx - x) / (Math.abs(tx - x) + Math.abs(ty - y)))) x += dx; else y += dy;
    }
  }
}

const gens = {
  forest(r) {
    const b = new B(64, 44, T.GRASS, 11, r);
    b.path(2, 24, 61, 16, 2, T.DIRT); b.path(30, 2, 36, 41, 2, T.DIRT);
    b.room(44, 26, 9, 7, T.WOOD); b.doors({ v: false, at: 26, a: 44, b: 52 }); b.doors({ v: true, at: 44, a: 26, b: 32 });
    b.room(10, 7, 8, 6, T.WOOD); b.doors({ v: false, at: 12, a: 10, b: 17 }); b.doors({ v: true, at: 17, a: 7, b: 12 });
    b.hides(2, [45, 27, 7, 5]); b.hides(2, [11, 8, 6, 4]);
    b.ring(0, 0, 64, 44, T.TREE);
    b.scatter(T.HIDE, 8, null, { on: T.GRASS }); // hollow logs
    b.scatter(T.TREE, 210, null, { on: T.GRASS });
    b.scatter(T.OBST, 22, null, { on: T.GRASS });
    b.cover(40, null, 8, T.GRASS);
    return b;
  },
  hospital(r) {
    const b = new B(60, 40, T.CONCRETE, 23, r);
    b.ring(0, 0, 60, 40, T.WALL);
    b.block(0, 0, 28, 18, T.CONCRETE, 5, { s: 2, e: 2 });
    b.block(32, 0, 28, 18, T.CONCRETE, 6, { s: 2, w: 1 });
    b.block(0, 22, 28, 18, T.WOOD, 6, { n: 2, e: 1 });
    b.block(32, 22, 28, 18, T.METAL, 5, { n: 2, w: 2 });
    b.hides(30);
    b.scatter(T.OBST, 34); b.cover(16, null, 3);
    b.scatter(T.GLASS, 14);
    return b;
  },
  school(r) {
    const b = new B(64, 44, T.WOOD, 41, r);
    b.ring(0, 0, 64, 44, T.WALL);
    b.block(0, 0, 64, 11, T.WOOD, 8, { s: 5 });
    b.block(0, 33, 64, 11, T.CONCRETE, 8, { n: 5 });
    b.block(0, 14, 13, 16, T.WOOD, 6, { e: 2, n: 1, s: 1 });
    b.block(51, 14, 13, 16, T.WOOD, 6, { w: 2, n: 1, s: 1 });
    b.room(17, 15, 30, 14, T.GRASS);
    b.doors({ v: false, at: 15, a: 17, b: 46 }, 2); b.doors({ v: false, at: 28, a: 17, b: 46 }, 2);
    b.doors({ v: true, at: 17, a: 15, b: 28 }); b.doors({ v: true, at: 46, a: 15, b: 28 });
    b.hides(34);
    b.scatter(T.TREE, 14, [18, 16, 28, 12], { on: T.GRASS }); b.cover(9, [18, 16, 28, 12], 6, T.GRASS);
    b.scatter(T.OBST, 46); b.scatter(T.GLASS, 10); b.cover(6, null, 2, T.WOOD);
    return b;
  },
  village(r) {
    const b = new B(64, 46, T.GRASS, 77, r);
    b.rect(1, 22, 62, 3, T.DIRT); b.rect(31, 1, 3, 44, T.DIRT); b.rect(28, 19, 9, 9, T.DIRT);
    const spots = [[5, 4], [18, 5], [40, 4], [52, 6], [5, 30], [18, 31], [40, 30], [52, 32], [19, 13], [42, 13]];
    for (const [x, y] of spots) {
      const w = b.S.int(7, 9), h = y === 13 ? 6 : b.S.int(6, 8);
      b.room(x, y, w, h, T.WOOD);
      b.doors({ v: false, at: y + h - 1, a: x, b: x + w - 1 });
      b.doors(b.S() < 0.5 ? { v: true, at: x, a: y, b: y + h - 1 } : { v: true, at: x + w - 1, a: y, b: y + h - 1 });
      b.hides(2, [x + 1, y + 1, w - 2, h - 2]);
    }
    b.ring(0, 0, 64, 46, T.TREE);
    b.rect(32, 23, 1, 1, T.OBST); // the well
    for (let i = 0; i < 10; i++) b.R() < 0.5 ? b.scatter(T.OBST, 1, null, { w: 4, on: T.GRASS }) : b.scatter(T.OBST, 1, null, { h: 4, on: T.GRASS });
    b.scatter(T.HIDE, 5, null, { on: T.GRASS }); // haystacks
    b.scatter(T.TREE, 70, null, { on: T.GRASS }); b.cover(28, null, 6, T.GRASS); b.scatter(T.GLASS, 6, null, { on: T.DIRT });
    return b;
  },
  factory(r) {
    const b = new B(64, 42, T.CONCRETE, 95, r);
    b.rect(1, 17, 45, 4, T.METAL); b.rect(20, 1, 4, 40, T.METAL);
    b.ring(0, 0, 64, 42, T.WALL);
    b.block(46, 0, 18, 42, T.WOOD, 6, { w: 4 });
    b.block(0, 30, 15, 12, T.METAL, 5, { n: 1, e: 1 });
    for (let i = 0; i < 9; i++) b.scatter(T.OBST, 1, [2, 2, 42, 37], { w: 5, h: 2 });
    for (let i = 0; i < 6; i++) b.scatter(T.OBST, 1, [2, 2, 42, 37], { w: 2, h: 5 });
    for (let i = 0; i < 6; i++) b.scatter(T.WALL, 1, [2, 2, 42, 37], { w: 3, h: 2 });
    b.hides(14, [47, 1, 16, 40]); b.hides(10, [1, 1, 44, 40]);
    b.scatter(T.HIDE, 5, [2, 2, 42, 37]); // empty crates
    b.scatter(T.OBST, 26); b.cover(14, null, 3); b.scatter(T.GLASS, 14);
    return b;
  },
  house(r) {
    const b = new B(58, 42, T.GRASS, 133, r);
    b.block(8, 6, 42, 18, T.WOOD, 5, { n: 2, w: 1, e: 1 });
    b.block(8, 23, 21, 13, T.WOOD, 4, { n: 2, w: 1, s: 1 });
    b.block(28, 23, 22, 13, T.CONCRETE, 5, { n: 2, e: 1, s: 1, w: 1 });
    b.hides(26, [8, 6, 42, 30]);
    b.ring(0, 0, 58, 42, T.TREE);
    b.scatter(T.OBST, 24, [9, 7, 40, 28]); b.cover(8, [9, 7, 40, 28], 2, T.WOOD); b.scatter(T.GLASS, 10, [9, 7, 40, 28]);
    b.scatter(T.TREE, 50, null, { on: T.GRASS }); b.cover(18, null, 6, T.GRASS); b.scatter(T.HIDE, 3, null, { on: T.GRASS });
    return b;
  },
};

/** Tiles reachable on foot (4-neighbour flood) from the largest open region. */
export function mainRegion(m) {
  const seen = new Int32Array(m.w * m.h).fill(-1);
  let best = -1, bestN = 0, id = 0;
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] !== -1 || solid(m.tiles[s])) continue;
    const q = [s]; seen[s] = id; let n = 0;
    while (q.length) {
      const c = q.pop(); n++;
      const x = c % m.w, y = (c / m.w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy, k = Y * m.w + X;
        if (X < 0 || Y < 0 || X >= m.w || Y >= m.h || seen[k] !== -1 || solid(m.tiles[k])) continue;
        seen[k] = id; q.push(k);
      }
    }
    if (n > bestN) { bestN = n; best = id; }
    id++;
  }
  return { has: (x, y) => x >= 0 && y >= 0 && x < m.w && y < m.h && seen[y * m.w + x] === best, size: bestN, regions: id };
}

export function generateMap(id, seed) {
  if (!gens[id]) throw new Error('unknown map ' + id);
  const b = gens[id](seed >>> 0);
  const m = { id, name: MAPS.find((x) => x.id === id).name, seed, w: b.w, h: b.h, tiles: b.tiles, open: new Uint8Array(b.w * b.h) };
  const main = mainRegion(m);
  m.lost = 0; m.hides = []; m.doorList = [];
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const i = y * m.w + x, t = m.tiles[i];
    if (!solid(t) && !main.has(x, y)) { m.tiles[i] = T.WALL; m.lost++; } // seal unreachable pockets
    else if (t === T.HIDE) {
      if (main.has(x + 1, y) || main.has(x - 1, y) || main.has(x, y + 1) || main.has(x, y - 1)) m.hides.push({ x, y, i }); else m.tiles[i] = T.WALL;
    } else if (t === T.DOOR) m.doorList.push({ x, y, i });
  }
  m.spawns = [];
  for (let gap = 8; gap >= 4 && m.spawns.length < 16; gap--) {
    for (let k = 0; k < 600 && m.spawns.length < 16; k++) {
      const x = b.R.int(2, m.w - 3), y = b.R.int(2, m.h - 3), t = m.tiles[y * m.w + x];
      if (!main.has(x, y) || !FLOORS.has(t)) continue;
      if (m.spawns.some((s) => Math.hypot(s.tx - x, s.ty - y) < gap)) continue;
      m.spawns.push({ tx: x, ty: y, x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
    }
  }
  m.exits = pickExits(m, main, b.R);
  Object.assign(m, (({ switches, crates }) => ({ switches, traps: crates }))(pickObjectives(m, main, b.R)));
  return m;
}

/** Open 3x3 floor patches (all reachable), for gates, switches and crates. */
function openPatches(m, main) {
  const out = [];
  for (let y = 2; y < m.h - 2; y++) for (let x = 2; x < m.w - 2; x++) {
    let ok = true;
    for (let j = -1; j <= 1 && ok; j++) for (let i = -1; i <= 1; i++) {
      if (!FLOORS.has(m.tiles[(y + j) * m.w + x + i]) || !main.has(x + i, y + j)) { ok = false; break; }
    }
    if (ok) out.push({ tx: x, ty: y, x: (x + 0.5) * TILE, y: (y + 0.5) * TILE });
  }
  return out;
}
/** Greedy farthest-point sampling: up to n spots, each at least minD tiles from every chosen spot and from `avoid`. */
function spread(cands, n, minD, R, avoid = []) {
  const far = (c, set) => (set.length ? Math.min(...set.map((o) => Math.hypot(o.tx - c.tx, o.ty - c.ty))) : Infinity);
  const pool = cands.filter((c) => far(c, avoid) >= minD);
  if (!pool.length) return [];
  const out = [pool[Math.floor(R() * pool.length)]];
  while (out.length < n) {
    let best = null, bd = -1;
    for (const c of pool) { const d = far(c, out); if (d > bd) { bd = d; best = c; } }
    if (!best || bd < minD) break;
    out.push(best);
  }
  return out;
}
function pickExits(m, main, R) {
  const cands = openPatches(m, main);
  if (!cands.length) { const s = m.spawns[0]; return [{ tx: s.tx, ty: s.ty, x: s.x, y: s.y }]; }
  return spread(cands, 4, 8, R);
}
/** Power switches and trap crates: spread over the map, clear of the gate candidates and of each other. */
function pickObjectives(m, main, R) {
  const cands = openPatches(m, main);
  const switches = spread(cands, 6, 9, R, m.exits.slice(0, 1));
  const crates = spread(cands.filter((c) => !switches.includes(c)), 4, 7, R, switches);
  return { switches, crates };
}
