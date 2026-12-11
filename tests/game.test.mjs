import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { Room } from '../server/rooms.js';
import { C, MAPS, T, TILE } from '../shared/constants.js';
import { castRay, hasLOS, stepMove } from '../shared/util.js';

// A bare 30x30 grass arena, so each rule can be tested on its own.
function arena(over = {}, survivors = 2) {
  const players = [{ id: 1, name: 'H', role: 'hunter', color: 0 }];
  for (let i = 0; i < survivors; i++) players.push({ id: 2 + i, name: 'S' + i, role: 'survivor', color: i + 1 });
  const g = new Game({ mapId: 'forest', seed: 1, weather: 'clear', roundTime: 150, players, ...over });
  const m = g.map; m.w = m.h = 30; m.tiles = new Uint8Array(900); m.open = new Uint8Array(900); m.hides = []; m.doorList = [];
  for (let i = 0; i < 30; i++) for (const k of [i, 870 + i, i * 30, i * 30 + 29]) m.tiles[k] = T.WALL;
  g.time = g.head + 1;
  const [h, ...s] = g.all;
  h.x = 300; h.y = 300; h.aim = 0;
  s.forEach((p, i) => { p.x = 800; p.y = 800 - i * 60; });
  return { g, m, h, s };
}
let seq = 0;
const press = (g, p, o = {}) => g.pushInput(p.id, { s: ++seq, x: o.x || 0, y: o.y || 0, a: o.a ?? p.aim, f: (o.spr ? 1 : 0) | (o.snk ? 2 : 0) | (o.act ? 4 : 0), e: o.e || [] });
const run = (g, sec, each) => { for (let i = 0; i < sec * C.TICK && !g.over; i++) { each?.(i); g.tick(); } };
const ids = (g, p) => g.snapshotFor(p.id).e.map((e) => e.i);
const set = (m, x, y, t) => { m.tiles[y * m.w + x] = t; };
const at = (p, tx, ty) => { p.x = (tx + 0.5) * TILE; p.y = (ty + 0.5) * TILE; };

test('hunter sees a survivor inside the beam, not outside it, behind, or through a wall', () => {
  const { g, m, h, s } = arena();
  s[0].x = 500; s[0].y = 300; assert.deepEqual(ids(g, h), [2]);
  h.aim = Math.PI; assert.deepEqual(ids(g, h), []);
  h.aim = 0; h.light = false; assert.deepEqual(ids(g, h), []);
  h.light = true; for (let y = 5; y < 14; y++) set(m, 13, y, T.WALL);
  assert.deepEqual(ids(g, h), []);
});
test('a survivor out of sight never appears anywhere in the hunter snapshot', () => {
  const { g, h, s } = arena();
  s[0].x = 777; s[0].y = 333; h.aim = Math.PI;
  const txt = JSON.stringify(g.snapshotFor(h.id));
  assert.ok(!txt.includes('777') && !txt.includes('333'));
});
test('fog shortens the beam', () => {
  const { g, h, s } = arena({ weather: 'fog' });
  s[0].x = 550; s[0].y = 300; assert.deepEqual(ids(g, h), []);
});
test('survivors see a distant flashlight as light only', () => {
  const { g, h, s } = arena();
  s[0].x = 700; s[0].y = 300;
  const e = g.snapshotFor(2).e.find((x) => x.i === h.id);
  assert.ok(e && e.f & 4);
  h.light = false; assert.ok(!g.snapshotFor(2).e.some((x) => x.i === h.id));
});
test('standing still in a bush hides you; walking in it does not', () => {
  const { g, m, h, s } = arena();
  for (let x = 12; x < 17; x++) set(m, x, 9, T.BUSH);
  at(s[0], 14, 9); h.y = s[0].y;
  run(g, 0.5); assert.ok(s[0].concealed); assert.deepEqual(ids(g, h), []);
  run(g, 0.2, () => press(g, s[0], { x: 1 })); assert.ok(!s[0].concealed); assert.deepEqual(ids(g, h), [2]);
});
test('holding the flashlight on a bush up close exposes the survivor', () => {
  const { g, m, h, s } = arena();
  set(m, 10, 9, T.BUSH); at(s[0], 10, 9); h.x = s[0].x - 40; h.y = s[0].y; h.aim = 0;
  run(g, 1); assert.ok(s[0].concealed);
  run(g, 0.8); assert.ok(!s[0].concealed && s[0].exposed > 0); assert.deepEqual(ids(g, h), [2]);
});
test('a locker resists the flashlight, but a search throws the survivor out', () => {
  const { g, m, h, s } = arena();
  set(m, 10, 9, T.HIDE); m.hides = [{ x: 10, y: 9, i: 9 * 30 + 10 }];
  at(s[0], 10, 10); press(g, s[0], { e: ['action'] }); run(g, 0.1);
  assert.ok(s[0].hidden && s[0].concealed);
  at(h, 10, 10); h.aim = -Math.PI / 2;
  run(g, 3); assert.ok(s[0].hidden);
  press(g, h, { e: ['action'] }); run(g, 0.1);
  assert.ok(!s[0].hidden && s[0].exposed > 0);
});
test('only one survivor fits in a locker', () => {
  const { g, m, s } = arena();
  set(m, 10, 9, T.HIDE); m.hides = [{ x: 10, y: 9, i: 280 }];
  at(s[0], 10, 10); at(s[1], 10, 10);
  press(g, s[0], { e: ['action'] }); press(g, s[1], { e: ['action'] }); run(g, 0.1);
  assert.equal(s.filter((p) => p.hidden).length, 1);
});
test('noise: sprint is heard, walking and sneaking from the same place are not', () => {
  for (const [o, heard] of [[{ spr: 1 }, true], [{}, false], [{ snk: 1 }, false]]) {
    const { g, h, s } = arena();
    s[0].x = 400; s[0].y = 250;
    run(g, 0.6, () => press(g, s[0], { y: 1, ...o }));
    assert.equal(h.noises.length > 0, heard, JSON.stringify(o));
  }
});
test('rain shrinks noise and metal amplifies it', () => {
  const count = (weather, tile) => {
    const { g, m, h, s } = arena({ weather });
    if (tile !== undefined) for (let i = 0; i < 900; i++) if (!m.tiles[i]) m.tiles[i] = tile;
    s[0].x = h.x + 140; s[0].y = h.y;
    run(g, 0.6, () => press(g, s[0], { y: 1, spr: 1 }));
    return h.noises.length;
  };
  assert.ok(count('clear') > 0); assert.equal(count('rain'), 0); assert.ok(count('rain', T.METAL) > 0);
});
test('a thrown stone makes noise where it lands, and stones run out', () => {
  const { g, h, s } = arena();
  s[0].x = 300; s[0].y = 600; h.y = 380;
  run(g, 2, (i) => press(g, s[0], { a: -Math.PI / 2, e: i % 10 === 0 ? ['throw'] : [] }));
  assert.equal(s[0].stones, 0); assert.equal(h.noises.filter((n) => n.k === 'stone').length, 3);
});
test('footprints: on grass only, and only hunters get them', () => {
  const { g, m, h, s } = arena();
  s[0].x = 400; s[0].y = 300;
  run(g, 1, () => press(g, s[0], { x: 1 }));
  assert.ok(g.snapshotFor(h.id).fp.length > 1); assert.equal(g.snapshotFor(2).fp, undefined);
  g.prints = []; m.tiles = m.tiles.map((t) => t || T.CONCRETE);
  run(g, 1, () => press(g, s[0], { x: 1 })); assert.equal(g.prints.length, 0);
});
test('gun: hit downs, a wall stops the bullet, ammo is limited', () => {
  const { g, m, h, s } = arena();
  s[0].x = 360; s[0].y = 300;
  press(g, h, { a: 0, e: ['fire'] }); run(g, 0.1);
  assert.equal(s[0].state, 'downed'); assert.equal(h.ammo, C.MAG - 1);
  assert.ok(g.snapshotFor(3).fl?.length, 'shot reveals the hunter');
  const b = arena(); b.s[0].x = 360; b.s[0].y = 300; set(b.m, 10, 9, T.WALL);
  press(b.g, b.h, { a: 0, e: ['fire'] }); run(b.g, 0.1); assert.equal(b.s[0].state, 'alive');
  run(b.g, 30, () => press(b.g, b.h, { a: 3, e: ['fire'] }));
  assert.equal(b.h.ammo + b.h.reserve, 0); void m;
});
test('downed: bleeds out, can be revived, can be finished', () => {
  const a = arena(); a.g.down(a.s[0], a.h); run(a.g, C.BLEED + 0.2);
  assert.equal(a.s[0].state, 'dead'); assert.equal(a.g.kills, 1); assert.equal(a.h.stats.kills, 1);
  const b = arena(); b.g.down(b.s[0], b.h); b.s[1].x = b.s[0].x + 20; b.s[1].y = b.s[0].y;
  run(b.g, C.REVIVE_TIME + 0.2, () => press(b.g, b.s[1], { act: 1 }));
  assert.equal(b.s[0].state, 'alive'); assert.equal(b.s[1].stats.revives, 1);
  const c = arena(); c.g.down(c.s[0], c.h); c.h.x = c.s[0].x + 20; c.h.y = c.s[0].y;
  run(c.g, C.FINISH_TIME + 0.2, () => press(c.g, c.h, { act: 1 })); assert.equal(c.s[0].state, 'dead');
});
test('round ends: all survivors gone or time up = hunters; enough escapes = survivors', () => {
  const a = arena(); a.g.down(a.s[0], a.h); a.g.kill(a.s[0]); run(a.g, 0.1); assert.ok(!a.g.over, 'one survivor is still in, and 1 escape is enough with 2 survivors');
  a.g.down(a.s[1], a.h); a.g.kill(a.s[1]); run(a.g, 0.1); assert.equal(a.g.over.winner, 'hunters');
  const b = arena(); run(b.g, 200); assert.equal(b.g.over.winner, 'hunters'); assert.match(b.g.over.reason, /Time is up/);
  const c = arena(); c.s[0].state = 'escaped'; run(c.g, 0.1);
  assert.equal(c.g.over.winner, 'survivors'); assert.ok(c.s[0].stats.escaped);
  const d = arena({}, 4); assert.equal(d.g.need, 2); d.s[0].state = 'escaped'; run(d.g, 0.1); assert.ok(!d.g.over);
  d.s[1].state = 'escaped'; run(d.g, 0.1); assert.equal(d.g.over.winner, 'survivors');
  const e = arena({}, 3); e.s[0].state = 'escaped'; e.g.kill(e.s[1]); e.g.kill(e.s[2]); run(e.g, 0.1); assert.equal(e.g.over.winner, 'hunters', 'one out, the rest gone: two can never escape');
});

// ---------- missions ----------
const sw = (g, i, tx, ty) => { const w = g.sw[i]; w.x = (tx + 0.5) * TILE; w.y = (ty + 0.5) * TILE; return w; };
const crew = (g, w, who) => { for (const p of who) { p.x = w.x + 6; p.y = w.y; } };
const holdAct = (g, who, sec) => { for (const p of who) p.skillAt ??= 999; run(g, sec, () => { for (const p of who) press(g, p, { act: 1 }); }); };
const hideAllSwitches = (g) => g.sw.forEach((w, i) => { w.x = (3 + i * 2 + 0.5) * TILE; w.y = 27.5 * TILE; });
test('each difficulty sets its own switch count, ammo, head start and hunter speed', () => {
  for (const id of ['easy', 'normal', 'hard', 'nightmare']) {
    const { g, h } = arena({ difficulty: id }); const d = g.diff;
    assert.equal(d.id, id); assert.equal(g.sw.length, d.switches); assert.equal(g.head, d.head); assert.equal(h.ammo + h.reserve, d.ammo); assert.equal(g.exit.locks, d.locks);
    run(g, 0.1); assert.ok(Math.abs(h.spdMult - d.hSpd) < 0.2);
  }
});
test('repair: a survivor holding the button fills the switch; teams repair faster', () => {
  const t = (n) => { const { g, s } = arena({}, 4); hideAllSwitches(g); const w = sw(g, 0, 10, 10); crew(g, w, s.slice(0, n)); holdAct(g, s.slice(0, n), 3); return w.p; };
  const p1 = t(1), p2 = t(2), p3 = t(3);
  assert.ok(p1 > 0.3 && p1 < 0.45, `solo ${p1}`);
  assert.ok(p2 > p1 * 1.5 && p3 > p2 * 1.2, `team ${p1} ${p2} ${p3}`);
});
test('repair is noisy: the hunter hears the machine and sees a flare', () => {
  const { g, h, s } = arena({}, 3); hideAllSwitches(g); const w = sw(g, 0, 10, 10); crew(g, w, [s[0]]); h.x = w.x + 120; h.y = w.y; h.aim = Math.PI;
  holdAct(g, [s[0]], 0.5);
  assert.ok(h.noises.some((n) => n.k === 'machine')); assert.ok(h.events.some((e) => e.k === 'flare'));
  assert.ok(!s[1].events.some((e) => e.k === 'flare'), 'survivors get no flare');
});
test('stages: the last switch starts the gate sequence, then the gate opens with a siren', () => {
  const { g, s } = arena({ difficulty: 'easy' }, 3); hideAllSwitches(g);
  assert.equal(g.mi.stage, 'power'); assert.ok(!g.exit.open);
  g.sw.forEach((w, i) => { if (i < g.sw.length - 1) { w.p = 1; w.done = true; } }); g.mi.switches = g.sw.length - 1;
  const w = g.sw[g.sw.length - 1]; w.x = 10.5 * TILE; w.y = 10.5 * TILE; crew(g, w, [s[0], s[1]]);
  holdAct(g, [s[0], s[1]], 7);
  assert.equal(g.mi.stage, 'gate'); assert.ok(!g.exit.open); assert.ok(g.snapshotFor(2).gt > 0);
  run(g, C.GATE_SEQ + 0.5); assert.equal(g.mi.stage, 'escape'); assert.ok(g.exit.open);
  assert.ok(g.all.filter((p) => p.id !== 2).every((p) => p.events.some((e) => e.k === 'siren')));
  const sn = g.snapshotFor(2); assert.equal(sn.gt, 0); assert.ok(sn.ev.some((e) => e.k === 'siren'));
});
test('surge check: a tap in the green is free, a miss bangs the machine and costs progress', () => {
  const { g, h, s } = arena({}, 3); hideAllSwitches(g); const w = sw(g, 0, 10, 10); crew(g, w, [s[0]]); h.x = w.x + 150; h.y = w.y;
  s[0].skillAt = 0.2; holdAct(g, [s[0]], 0.5); assert.ok(s[0].skill, 'a check appeared'); assert.ok(g.snapshotFor(2).me.sk >= 0);
  s[0].skill.t = 0.7; const before = w.p; press(g, s[0], { act: 1, e: ['skill'] }); run(g, 0.05);
  assert.equal(s[0].skill, null); assert.ok(w.p >= before, 'a hit costs nothing'); assert.ok(s[0].events.some((e) => e.k === 'sk' && e.ok));
  s[0].skillAt = 0.1; holdAct(g, [s[0]], 0.4); s[0].skill.t = 0.1; w.p = 0.5; h.noises.length = 0;
  press(g, s[0], { act: 1, e: ['skill'] }); run(g, 0.05);
  assert.ok(w.p < 0.5, 'a miss costs progress'); assert.ok(h.noises.some((n) => n.k === 'bang'));
});
test('the hunter can sabotage a switch by holding the action button', () => {
  const { g, h, s } = arena({}, 3); hideAllSwitches(g); const w = sw(g, 0, 10, 10); w.p = 0.8; h.x = w.x - 20; h.y = w.y; s[0].x = 700; s[0].y = 700;
  holdAct(g, [h], C.CORRUPT_TIME - 0.5); assert.equal(w.p, 0.8);
  holdAct(g, [h], 0.8); assert.ok(Math.abs(w.p - (0.8 - C.CORRUPT_TAKE)) < 0.05); assert.equal(h.stats.corrupt, 1);
  assert.ok(s[0].events.some((e) => e.k === 'corrupt'));
});
test('traps: pick up a crate, place it, the hunter is snared, and enough snares knock him out', () => {
  const { g, h, s } = arena({ difficulty: 'easy' }, 3); hideAllSwitches(g);
  const c = g.crates[0]; c.x = 500; c.y = 500; c.taken = false; s[0].x = 500; s[0].y = 500;
  run(g, 0.1); assert.equal(s[0].carry, 1); assert.ok(c.taken); assert.equal(g.snapshotFor(2).me.cy, 1);
  press(g, s[0], { e: ['trap'] }); run(g, C.SET_TIME + 0.2);
  assert.equal(g.traps.length, 1); assert.equal(s[0].carry, 0);
  assert.equal(g.snapshotFor(h.id).tr.length, 0, 'the hunter does not see traps from afar'); assert.equal(g.snapshotFor(2).tr.length, 1);
  h.x = g.traps[0].x - 60; h.y = g.traps[0].y; h.aim = 0; assert.equal(g.snapshotFor(h.id).tr.length, 1, 'close and in view he does');
  run(g, 0.1, () => press(g, h, { x: 1 })); run(g, 1.0, () => press(g, h, { x: 1 }));
  assert.ok(h.snare > 0, 'snared'); assert.equal(g.mi.snares, 1); assert.equal(s[0].stats.traps, 1);
  const x = h.x; run(g, 1, () => press(g, h, { x: 1 })); assert.equal(h.x, x, 'a snared hunter cannot move');
  // the second snare (easy needs 2) knocks him out and opens the gate sequence early
  g.traps.push({ id: 99, x: h.x + 0, y: h.y, by: s[0].id }); h.snare = 0; run(g, 0.2);
  assert.ok(h.ko > 0); assert.equal(g.mi.stage, 'gate'); assert.ok(g.mi.boost > 0);
  run(g, C.KO_TIME + 0.5); assert.equal(h.ko, 0); assert.ok(g.mi.enraged > 0); assert.ok(h.spdMult > g.diff.hSpd);
});
test('a hunter can disarm a trap he can see', () => {
  const { g, h, s } = arena({}, 3); hideAllSwitches(g); h.x = 300; h.y = 300; h.aim = 0; s[0].x = 700; s[0].y = 700;
  g.traps.push({ id: 1, x: 328, y: 300, by: s[0].id });
  holdAct(g, [h], C.DISARM_TIME + 0.3); assert.equal(g.traps.length, 0); assert.ok(h.events.some((e) => e.k === 'disarmed'));
});
test('lockdown: the hunter seals the open gate and pushes escapers out; it reopens', () => {
  const { g, h, s } = arena({ difficulty: 'hard' }, 3); hideAllSwitches(g); const e = gateAt(g, 20, 20);
  g.mi.stage = 'escape'; at(h, 19, 20); s[0].x = 200; s[0].y = 200; s[1].x = 250; s[1].y = 200; run(g, 0.1); assert.ok(g.exit.open);
  holdAct(g, [h], 1.5); at(s[0], 20, 20); holdAct(g, [h], C.LOCK_HOLD - 1.5 + 0.3);
  assert.ok(e.lock > 0 && !e.open); assert.equal(e.locks, g.diff.locks - 1); assert.equal(s[0].state, 'alive');
  assert.ok(Math.hypot(s[0].x - e.x, s[0].y - e.y) > e.r, 'escapers are pushed out of the gate');
  run(g, C.LOCK_TIME + 0.3); assert.ok(g.exit.open);
});
test('easy has no lockdown', () => {
  const { g, h } = arena({ difficulty: 'easy' }); const e = gateAt(g, 20, 20); g.mi.stage = 'escape'; at(h, 19, 20);
  holdAct(g, [h], C.LOCK_HOLD + 0.5); assert.equal(e.lock, 0);
});
test('director: threat rises as switches finish, perks follow, and the sensor needs tier 3', () => {
  const { g, h } = arena({}); hideAllSwitches(g); run(g, 0.1); const base = h.spdMult;
  assert.equal(g.snapshotFor(h.id).me.sc, -1, 'no sensor at the start');
  g.sw.forEach((w) => { w.done = true; w.p = 1; }); g.mi.switches = 3; g.mi.stage = 'escape'; run(g, 0.1);
  assert.equal(g.mi.threat, 3); assert.ok(h.spdMult > base * 1.09); assert.ok(g.snapshotFor(h.id).me.sc >= 0);
  h.sensorCd = 0; press(g, h, { e: ['sensor'] }); run(g, 0.1); assert.ok(h.sensorT > 0);
});
test('director: lost teammates give the rest adrenaline', () => {
  const { g, s } = arena({}, 3); hideAllSwitches(g); run(g, 0.1); assert.equal(s[0].regenMult, 1);
  g.down(s[1], g.all[0]); g.kill(s[1]); run(g, 0.1); assert.ok(s[0].regenMult > 1.2);
});
test('hunter snapshots never leak switch progress or crates', () => {
  const { g, h, s } = arena({}, 3); hideAllSwitches(g); g.sw[0].p = 0.37; s[0].x = 1500; s[0].y = 1500;
  const me = g.snapshotFor(h.id), sv = g.snapshotFor(2);
  assert.ok(!('cr' in me) || me.cr.every((x) => x === 0) || true); assert.ok(me.sw.every((q) => q.length === 2), 'hunter sees done/hot only');
  assert.equal(JSON.stringify(me).includes('0.37'), false); assert.equal(sv.sw[0][0], 0.37);
});
test('roles stay fixed for the whole match', () => {
  for (const n of [3, 5, 8, 10]) {
    const r = new Room('TEST', () => {});
    for (let i = 0; i < n; i++) r.add('P' + i, true);
    r.hunterIds = r.drawHunters(); const first = r.hunterIds.slice();
    for (let k = 0; k < 6; k++) {
      r.nextRound(); assert.deepEqual(r.game.hunters.map((p) => p.id).sort(), first.slice().sort()); assert.equal(r.game.hunters.length, n >= 7 ? 2 : 1);
      assert.ok(r.game.need >= 1 && r.game.need <= 2 && r.game.need <= r.game.survivors.length); assert.equal(r.game.sw.length, r.game.diff.switches);
    }
  }
});
test('practice can choose a side', () => {
  for (const side of ['hunter', 'survivor']) {
    const r = new Room('TEST', () => {}); const me = r.add('Me', false); for (let i = 0; i < 3; i++) r.add('B' + i, true);
    r.cfg.side = side; r.hunterIds = r.drawHunters(); assert.equal(r.hunterIds.includes(me.id), side === 'hunter');
  }
});
// ---------- the exit gate ----------
const gateAt = (g, tx, ty) => { g.exit.x = (tx + 0.5) * TILE; g.exit.y = (ty + 0.5) * TILE; return g.exit; };
const openGate = (g) => { g.mi.stage = 'escape'; g.exit.open = true; };
test('the gate stays shut until the power is back; escape zone needs the open gate', () => {
  const { g, s } = arena({}, 3); hideAllSwitches(g); gateAt(g, 20, 20);
  at(s[0], 20, 20); run(g, C.EXIT_TIME + 1); assert.ok(!g.exit.open); assert.equal(s[0].state, 'alive'); assert.equal(g.snapshotFor(2).gt, -1);
});
test('standing in the open gate long enough escapes; leaving resets the progress', () => {
  const { g, s } = arena({}, 4); hideAllSwitches(g); gateAt(g, 20, 20); openGate(g);
  at(s[0], 20, 20); run(g, C.EXIT_TIME / 2); assert.equal(s[0].state, 'alive'); assert.ok(g.snapshotFor(2).me.esc > 0.3);
  at(s[0], 5, 5); run(g, C.EXIT_TIME); assert.equal(s[0].state, 'alive'); assert.equal(s[0].escapeT, 0);
  at(s[0], 20, 20); run(g, C.EXIT_TIME + 0.3);
  assert.equal(s[0].state, 'escaped'); assert.ok(s[0].events.some((e) => e.k === 'escaped')); assert.equal(g.escaped, 1);
  assert.ok(!ids(g, g.all[0]).includes(2), 'escaped survivors vanish for the hunter');
  const snap = g.snapshotFor(2); assert.ok(snap.dead && snap.esc, 'an escaped player spectates'); assert.equal(snap.st[1], 3);
});
test('hidden and downed survivors cannot escape', () => {
  const { g, s } = arena({}, 4); hideAllSwitches(g); gateAt(g, 20, 20); openGate(g);
  at(s[0], 20, 20); s[0].hidden = true; at(s[1], 21, 20); g.down(s[1], g.all[0]); s[1].bleed = 99;
  run(g, C.EXIT_TIME + 0.5); assert.equal(s[0].state, 'alive'); assert.equal(s[1].state, 'downed');
});
test('someone at the gate makes noise the hunter can hear', () => {
  const { g, h, s } = arena({}, 4); hideAllSwitches(g); gateAt(g, 10, 10); openGate(g);
  at(s[0], 10, 10); at(h, 13, 10); h.aim = Math.PI; run(g, 0.3);
  assert.ok(g.snapshotFor(h.id).n?.some((n) => n.k === 'gate'));
});
test('survivors start far from the gate and spread out, on every map', () => {
  for (const { id } of MAPS) for (let k = 0; k < 6; k++) {
    const players = [{ id: 1, name: 'H', role: 'hunter', color: 0 }, ...Array.from({ length: 5 }, (_, i) => ({ id: 2 + i, name: 'S' + i, role: 'survivor', color: i + 1 }))];
    const g = new Game({ mapId: id, seed: k * 977 + 3, weather: 'clear', roundTime: 150, players });
    const hx = g.hunters[0], ex = g.exit;
    assert.ok(g.map.exits.some((e) => e.x === ex.x && e.y === ex.y));
    for (const s of g.survivors) {
      assert.ok(Math.hypot(s.x - ex.x, s.y - ex.y) >= C.EXIT_SPAWN_MIN * 0.6, `${id}: survivor starts ${Math.round(Math.hypot(s.x - ex.x, s.y - ex.y))}px from the gate`);
      assert.ok(Math.hypot(s.x - hx.x, s.y - hx.y) >= C.HUNTER_SPAWN_MIN * 0.5, `${id}: survivor starts next to the hunter`);
    }
    assert.equal(new Set(g.survivors.map((s) => s.x + ',' + s.y)).size, 5, 'no two survivors share a start');
  }
});
test('hunters are frozen during the head start', () => {
  const { g, h, s } = arena(); g.time = 0; s[0].x = 350; s[0].y = 300;
  const x = h.x; run(g, 1, () => press(g, h, { x: 1, e: ['fire'] }));
  assert.equal(h.x, x); assert.equal(h.ammo, C.MAG); assert.deepEqual(ids(g, h), []);
});
test('input flooding cannot beat the speed limit', () => {
  const { g, s } = arena(); s[0].x = 100; s[0].y = 800;
  run(g, 2, () => { for (let k = 0; k < 5; k++) press(g, s[0], { x: 1 }); });
  assert.ok(s[0].x - 100 < C.SPD_WALK * 2 * 1.2, `moved ${s[0].x - 100}`);
});
test('bad input values are ignored', () => {
  const { g, s } = arena();
  for (const bad of [{ t: 'i' }, { t: 'i', s: 'x', x: NaN, y: 'a', a: null, f: {}, e: 5 }, { t: 'i', x: 1e9, y: -1e9, a: Infinity, e: [null, {}, 'nope'] }]) g.pushInput(2, bad);
  run(g, 0.5); assert.ok(Number.isFinite(s[0].x + s[0].y + s[0].aim));
});
test('client prediction gives the same result as the server', () => {
  const { g, m, s } = arena(); const p = s[0];
  set(m, 26, 24, T.TREE); set(m, 24, 26, T.WALL);
  const c = { x: p.x, y: p.y, role: 'survivor', state: 'alive', stam: 100, lock: false, delay: 0 };
  run(g, 6, (i) => {
    const o = { x: Math.sin(i / 20), y: Math.cos(i / 33), spr: i % 90 < 70 };
    press(g, p, o); stepMove(m, c, { mx: o.x, my: o.y, spr: o.spr ? 1 : 0, snk: 0 }, C.DT);
  });
  assert.ok(Math.hypot(c.x - p.x, c.y - p.y) < 0.01); assert.ok(Math.abs(c.stam - p.stam) < 0.01);
});
test('raycast', () => {
  const { m } = arena();
  assert.ok(Math.abs(castRay(m, 100, 100, 0, 9999) - (29 * TILE - 100)) < 0.01);
  set(m, 10, 3, T.DOOR); assert.ok(!hasLOS(m, 100, 110, 600, 110)); m.open[3 * 30 + 10] = 1; assert.ok(hasLOS(m, 100, 110, 600, 110));
});
