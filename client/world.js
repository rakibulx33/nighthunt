// Mission props drawn into the world: power machines, trap crates and bear traps.
// The machines glow through the dark so everyone can see from afar where the objectives are.
const AMBER = '255,190,90', WHITE = '255,250,235', RED = '255,90,80';

/** s = { sw:[{x,y,p,done,n,hot}], crates:[{x,y,taken}], traps:[[x,y]], role, time } */
export function drawProps(g, s) {
  const t = s.time;
  for (const c of s.crates) {
    if (c.taken) continue;
    g.save(); g.translate(c.x, c.y);
    g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(-11, -6, 24, 20);
    g.fillStyle = '#5b4b36'; g.fillRect(-12, -10, 24, 20); g.fillStyle = '#7a6547'; g.fillRect(-12, -10, 24, 5);
    g.strokeStyle = '#2b2218'; g.lineWidth = 1.5; g.strokeRect(-12, -10, 24, 20); g.beginPath(); g.moveTo(-12, -10); g.lineTo(12, 10); g.moveTo(12, -10); g.lineTo(-12, 10); g.stroke();
    g.restore();
  }
  for (const w of s.sw) machine(g, w, t, s.role);
  for (const [x, y] of s.traps) trap(g, x, y, t);
}

function machine(g, w, t, role) {
  g.save(); g.translate(w.x, w.y);
  const live = w.n > 0, hot = w.hot > 0;
  g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.ellipse(2, 12, 20, 8, 0, 0, 7); g.fill();
  // cabinet
  g.fillStyle = '#25282b'; g.fillRect(-16, -16, 32, 28); g.fillStyle = '#3a3f44'; g.fillRect(-16, -16, 32, 6); g.fillStyle = '#16181a'; g.fillRect(-16, 8, 32, 4);
  g.strokeStyle = '#0c0d0e'; g.lineWidth = 1.5; g.strokeRect(-16, -16, 32, 28);
  g.fillStyle = '#0d0f10'; g.fillRect(-11, -7, 22, 11);
  // the screen: a bar that fills as it is repaired
  const col = w.done ? WHITE : hot ? RED : AMBER;
  g.fillStyle = `rgba(${col},${w.done ? 0.95 : 0.25 + 0.2 * Math.sin(t * 5 + w.x)})`; g.fillRect(-10, -6, 20, 9);
  if (!w.done) { g.fillStyle = `rgba(${AMBER},.95)`; g.fillRect(-10, -6, 20 * w.p, 9); }
  // lamps
  for (let i = 0; i < 3; i++) { g.fillStyle = w.done ? `rgba(${WHITE},1)` : (i / 3 < w.p ? `rgba(${AMBER},1)` : 'rgba(80,60,40,1)'); g.beginPath(); g.arc(-8 + i * 8, -12, 1.8, 0, 7); g.fill(); }
  // lever
  g.strokeStyle = '#8a8d90'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 8); g.lineTo(w.done ? 7 : -7, w.done ? -1 : 0); g.stroke();
  if (live && !w.done) { // sparks while it is being worked
    g.strokeStyle = `rgba(${WHITE},.9)`; g.lineWidth = 1;
    for (let i = 0; i < 3; i++) { const a = t * 17 + i * 2.1 + w.x, r = 8 + ((t * 9 + i) % 1) * 14; g.beginPath(); g.moveTo(Math.cos(a) * 6, Math.sin(a) * 4 - 2); g.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.7 - 2); g.stroke(); }
  }
  g.restore();
  // progress ring
  if (!w.done && w.p > 0) { g.strokeStyle = `rgba(${AMBER},.9)`; g.lineWidth = 3; g.beginPath(); g.arc(w.x, w.y - 2, 26, -1.57, -1.57 + 6.28 * w.p); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; g.beginPath(); g.arc(w.x, w.y - 2, 26, 0, 7); g.stroke(); }
}

function trap(g, x, y, t) {
  g.save(); g.translate(x, y);
  g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(0, 1, 14, 0, 7); g.fill();
  g.strokeStyle = '#7e8286'; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 12, 0, 7); g.stroke();
  g.fillStyle = '#b8bcc0';
  for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; g.beginPath(); g.moveTo(Math.cos(a - 0.15) * 12, Math.sin(a - 0.15) * 12); g.lineTo(Math.cos(a) * 6.5, Math.sin(a) * 6.5); g.lineTo(Math.cos(a + 0.15) * 12, Math.sin(a + 0.15) * 12); g.fill(); }
  g.fillStyle = `rgba(${RED},${0.35 + 0.25 * Math.sin(t * 4 + x)})`; g.beginPath(); g.arc(0, 0, 2.5, 0, 7); g.fill();
  g.restore();
}

/** Glows drawn over the darkness. */
export function drawGlow(g, s) {
  const t = s.time;
  for (const w of s.sw) {
    const col = w.done ? WHITE : w.hot > 0 ? RED : AMBER, a = w.done ? 0.34 : 0.2 + 0.1 * Math.sin(t * 3 + w.x) + (w.n > 0 ? 0.25 : 0);
    const r = w.done ? 96 : 70 + (w.n > 0 ? 24 : 0), q = g.createRadialGradient(w.x, w.y, 0, w.x, w.y, r);
    q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(1, `rgba(${col},0)`); g.fillStyle = q; g.fillRect(w.x - r, w.y - r, r * 2, r * 2);
  }
  for (const c of s.crates) if (!c.taken) { const q = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, 34); q.addColorStop(0, 'rgba(210,214,220,.2)'); q.addColorStop(1, 'rgba(210,214,220,0)'); g.fillStyle = q; g.fillRect(c.x - 34, c.y - 34, 68, 68); }
}
