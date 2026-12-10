import { TILE, solid } from './constants.js';
import { tileAt } from './util.js';

/** A* on tiles with 8 neighbours and no corner cutting. Returns tile-centre points or null. */
export function findPath(m, x0, y0, x1, y1, maxNodes = 4000) {
  const W = m.w, H = m.h;
  const sx = Math.floor(x0 / TILE), sy = Math.floor(y0 / TILE), gx = Math.floor(x1 / TILE), gy = Math.floor(y1 / TILE);
  if (gx < 0 || gy < 0 || gx >= W || gy >= H) return null;
  const start = sy * W + sx, goal = gy * W + gx;
  if (start === goal) return [{ x: x1, y: y1 }];
  const goalSolid = solid(tileAt(m, gx, gy)); // hide spots are solid: stop beside them
  const g = new Map([[start, 0]]), from = new Map(), closed = new Set();
  const heap = [[0, start]];
  const push = (f, n) => {
    let i = heap.push([f, n]) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let c = i * 2 + 1; if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[i][0] <= heap[c][0]) break;
        [heap[i], heap[c]] = [heap[c], heap[i]]; i = c;
      }
    }
    return top[1];
  };
  const free = (x, y) => !solid(tileAt(m, x, y));
  let n = 0;
  while (heap.length && n++ < maxNodes) {
    const cur = pop();
    if (closed.has(cur)) continue;
    closed.add(cur);
    const cx = cur % W, cy = (cur / W) | 0;
    if (cur === goal || (goalSolid && Math.abs(cx - gx) + Math.abs(cy - gy) === 1)) {
      const out = [];
      for (let k = cur; k !== start; k = from.get(k)) out.push({ x: (k % W + 0.5) * TILE, y: (((k / W) | 0) + 0.5) * TILE });
      return out.reverse();
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || !free(nx, ny)) continue;
      if (dx && dy && (!free(cx + dx, cy) || !free(cx, cy + dy))) continue;
      const k = ny * W + nx; if (closed.has(k)) continue;
      const c = g.get(cur) + (dx && dy ? 1.414 : 1);
      if (c < (g.get(k) ?? Infinity)) {
        g.set(k, c); from.set(k, cur);
        push(c + Math.hypot(nx - gx, ny - gy), k);
      }
    }
  }
  return null;
}
