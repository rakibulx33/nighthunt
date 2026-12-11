import { T, TILE, solid } from '../shared/constants.js';
import { tileAt } from '../shared/util.js';

// A small map in the corner. It only remembers the parts you have walked through or seen a teammate in,
// so it never tells you more than your own eyes did. Objectives are the exception: everyone is told where they are.
const SC = 2; // pixels per tile
export class Minimap {
  constructor(cv) { this.cv = cv; this.g = cv.getContext('2d'); }
  setMap(m) {
    this.m = m; const w = m.w * SC, h = m.h * SC;
    this.terrain = mk(w, h); this.mem = mk(w, h); this.seen = new Uint8Array(m.w * m.h);
    const g = this.terrain.getContext('2d');
    g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const t = tileAt(m, x, y);
      g.fillStyle = solid(t) ? '#6f747a' : t === T.BUSH ? '#2f3a30' : t === T.DOOR ? '#a39a85' : t === T.HIDE ? '#5a5f66' : '#2c3033';
      g.fillRect(x * SC, y * SC, SC, SC);
    }
    this.cv.width = Math.min(w, 140); this.cv.height = Math.min(h, 140);
    this.k = Math.min(this.cv.width / w, this.cv.height / h); this.cv.width = Math.round(w * this.k); this.cv.height = Math.round(h * this.k);
    this.frame = 0;
  }
  /** Reveal the area around (x,y) in world pixels. */
  reveal(x, y, r = 9) {
    const g = this.mem.getContext('2d'); g.fillStyle = '#fff';
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (i * i + j * j > r * r) continue;
      const X = tx + i, Y = ty + j; if (X < 0 || Y < 0 || X >= this.m.w || Y >= this.m.h) continue;
      const k = Y * this.m.w + X; if (this.seen[k]) continue; this.seen[k] = 1; g.fillRect(X * SC, Y * SC, SC, SC);
    }
  }
  /** pts: [{x,y,col,r,ring}] in world pixels; me: {x,y,a}. */
  draw(me, pts) {
    if (!this.m || ++this.frame % 3) return;
    this.reveal(me.x, me.y);
    const g = this.g, c = this.cv, s = SC * this.k / TILE * 1; // world px -> minimap px
    g.clearRect(0, 0, c.width, c.height);
    g.globalAlpha = 0.9; g.drawImage(this.terrain, 0, 0, c.width, c.height);
    // hide what has not been explored
    g.globalCompositeOperation = 'destination-in'; g.drawImage(this.mem, 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    for (const p of pts) {
      const x = p.x * s, y = p.y * s; g.fillStyle = p.col;
      if (p.ring) { g.strokeStyle = p.col; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, p.r || 4, 0, 7); g.stroke(); } else { g.beginPath(); g.arc(x, y, p.r || 2.5, 0, 7); g.fill(); }
    }
    g.save(); g.translate(me.x * s, me.y * s); g.rotate(me.a); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(5, 0); g.lineTo(-3, -3.4); g.lineTo(-3, 3.4); g.closePath(); g.fill(); g.restore();
  }
}
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
