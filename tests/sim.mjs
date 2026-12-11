// All-bot rounds on every map, per difficulty. Prints survivor win rates so balance changes can be measured.
//   node tests/sim.mjs [rounds-per-map=4] [difficulty|all]
import { Game } from '../server/game.js';
import { C, MAPS, WEATHER } from '../shared/constants.js';
import { DIFF_IDS } from '../shared/difficulty.js';
const N = +(process.argv[2] || 4);
const which = process.argv[3] || 'all';
export function makeGame(n, mapId, weather, seed, difficulty = 'normal') {
  const h = n >= 7 ? 2 : 1;
  const players = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: 'B' + i, color: 0, bot: true, role: i < h ? 'hunter' : 'survivor' }));
  return new Game({ mapId, seed, weather, players, difficulty });
}
export function runRound(g) {
  while (!g.over) {
    g.tick();
    if (g.tickNo % 2 === 0) { for (const p of g.all) JSON.stringify(g.snapshotFor(p.id)); g.endSnapshots(); }
    if (g.time > 400) throw new Error('round stuck');
    for (const p of g.all) if (!Number.isFinite(p.x + p.y + p.aim)) throw new Error('NaN position');
  }
}
if (process.argv[1] && process.argv[1].endsWith('sim.mjs')) {
  for (const diff of which === 'all' ? DIFF_IDS : [which]) {
    let tot = 0, sw = 0, ko = 0, esc = 0, svs = 0, len = 0, ms = 0, sws = 0;
    for (const { id } of MAPS) {
      for (let k = 0; k < N; k++) {
        const g = makeGame([4, 6, 8, 10][k % 4], id, Object.keys(WEATHER)[k % 4], k * 101 + 7, diff);
        const t0 = performance.now();
        try { runRound(g); } catch (e) { throw new Error(`${e.message} on ${id}/${diff}`); }
        ms += (performance.now() - t0) / g.tickNo;
        tot++; sw += g.over.winner === 'survivors'; len += g.time; esc += g.escaped; svs += g.survivors.length; sws += g.mi.switches;
        ko += g.all.some((p) => p.role === 'hunter' && p.stats.ko);
      }
    }
    console.log(`${diff.padEnd(9)} survivors won ${sw}/${tot} (${Math.round((sw / tot) * 100)}%)  avg ${(len / tot).toFixed(0)}s  switches ${(sws / tot).toFixed(1)}  escaped ${esc}/${svs}  ${(ms / tot).toFixed(2)}ms/tick`);
  }
}
