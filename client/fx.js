// Short-lived effects: shockwave rings, dust kicked up by runners, and drifting sparks.
export class Fx {
  constructor() { this.rings = []; this.dust = []; this.sparks = []; }
  clear() { this.rings.length = this.dust.length = this.sparks.length = 0; }
  /** An expanding ring, e.g. a siren or a trap snapping shut. */
  ring(x, y, col = '255,244,214', R = 160, life = 1.1, w = 3) { if (this.rings.length < 12) this.rings.push({ x, y, col, R, life, t: 0, w }); }
  puff(x, y, a) { if (this.dust.length < 40) this.dust.push({ x: x - Math.cos(a) * 8 + (Math.random() - 0.5) * 6, y: y - Math.sin(a) * 8 + (Math.random() - 0.5) * 6, vx: -Math.cos(a) * 14 + (Math.random() - 0.5) * 8, vy: -Math.sin(a) * 14 + (Math.random() - 0.5) * 8, t: 0, life: 0.5 + Math.random() * 0.3, r: 2 + Math.random() * 2 }); }
  spark(x, y, n = 6) { for (let i = 0; i < n && this.sparks.length < 60; i++) { const a = Math.random() * 6.28, v = 40 + Math.random() * 80; this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, t: 0, life: 0.3 + Math.random() * 0.4 }); } }
  /** Ground-level effects, drawn under the darkness. */
  drawGround(g, dt) {
    for (const d of this.dust) { d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; const a = Math.max(0, 1 - d.t / d.life) * 0.22; g.fillStyle = `rgba(190,190,180,${a})`; g.beginPath(); g.arc(d.x, d.y, d.r + d.t * 5, 0, 7); g.fill(); }
    this.dust = this.dust.filter((d) => d.t < d.life);
  }
  /** Light effects, drawn over the darkness. */
  drawLight(g, dt) {
    for (const r of this.rings) { r.t += dt; const p = r.t / r.life; if (p >= 1) continue; g.strokeStyle = `rgba(${r.col},${(1 - p) * 0.8})`; g.lineWidth = r.w * (1 - p * 0.6); g.beginPath(); g.arc(r.x, r.y, r.R * (1 - (1 - p) ** 2), 0, 7); g.stroke(); }
    this.rings = this.rings.filter((r) => r.t < r.life);
    g.fillStyle = 'rgba(255,230,170,1)';
    for (const s of this.sparks) { s.t += dt; s.vy += 160 * dt; s.x += s.vx * dt; s.y += s.vy * dt; g.globalAlpha = Math.max(0, 1 - s.t / s.life); g.fillRect(s.x, s.y, 1.6, 1.6); }
    g.globalAlpha = 1; this.sparks = this.sparks.filter((s) => s.t < s.life);
  }
}
