// All-bot rounds on every map. Prints win rates, so balance changes can be measured.
import { Game } from '../server/game.js';
import { C, MAPS, WEATHER } from '../shared/constants.js';
const N = +(process.argv[2] || 6);
export function makeGame(n, mapId, weather, seed) {
  const h = n >= 7 ? 2 : 1, sv = n - h;
  const players = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: 'B' + i, color: 0, bot: true, role: i < h ? 'hunter' : 'survivor' }));
  const f = C.OBJ_MIN + Math.random() * (C.OBJ_MAX - C.OBJ_MIN);
  return new Game({ mapId, seed, weather, players, objective: Math.max(1, Math.ceil(sv * f)), roundTime: n >= 7 ? C.ROUND_TIME_BIG : C.ROUND_TIME });
}
let tot = 0, hw = 0;
for (const { id } of MAPS) {
  let w = 0, len = 0, kills = 0, rev = 0, shots = 0, ms = 0;
  for (let k = 0; k < N; k++) {
    const g = makeGame([4, 6, 8, 10][k % 4], id, Object.keys(WEATHER)[k % 4], k * 101 + 7);
    const t0 = performance.now();
    while (!g.over) {
      g.tick();
      if (g.tickNo % 2 === 0) { for (const p of g.all) JSON.stringify(g.snapshotFor(p.id)); g.endSnapshots(); }
      if (g.time > 400) throw new Error('round stuck on ' + id);
      for (const p of g.all) if (!Number.isFinite(p.x + p.y + p.aim)) throw new Error('NaN position on ' + id);
    }
    ms += (performance.now() - t0) / g.tickNo;
    w += g.over.winner === 'hunters'; len += g.time; kills += g.kills;
    for (const p of g.all) { rev += p.stats.revives; if (p.role === 'hunter') shots += C.MAG + C.RESERVE - p.ammo - p.reserve; }
  }
  tot += N; hw += w;
  console.log(`${id.padEnd(9)} hunters ${w}/${N}  avg ${(len / N).toFixed(0)}s  kills ${(kills / N).toFixed(1)}  revives ${(rev / N).toFixed(1)}  shots ${(shots / N).toFixed(1)}  ${(ms / N).toFixed(2)}ms/tick`);
}
console.log(`total: hunters won ${hw}/${tot} (${Math.round((hw / tot) * 100)}%)`);
