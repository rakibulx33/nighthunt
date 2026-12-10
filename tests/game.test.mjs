import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { Room } from '../server/rooms.js';
import { C, T, TILE } from '../shared/constants.js';
import { castRay, hasLOS, stepMove } from '../shared/util.js';

// A bare 30x30 grass arena, so each rule can be tested on its own.
function arena(over = {}, survivors = 2) {
  const players = [{ id: 1, name: 'H', role: 'hunter', color: 0 }];
  for (let i = 0; i < survivors; i++) players.push({ id: 2 + i, name: 'S' + i, role: 'survivor', color: i + 1 });
  const g = new Game({ mapId: 'forest', seed: 1, weather: 'clear', objective: 1, roundTime: 150, players, ...over });
  const m = g.map; m.w = m.h = 30; m.tiles = new Uint8Array(900); m.open = new Uint8Array(900); m.hides = []; m.doorList = [];
  for (let i = 0; i < 30; i++) for (const k of [i, 870 + i, i * 30, i * 30 + 29]) m.tiles[k] = T.WALL;
  g.time = C.HEAD_START + 1;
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
  const a = arena({ objective: 2 }); a.g.down(a.s[0], a.h); run(a.g, C.BLEED + 0.2);
  assert.equal(a.s[0].state, 'dead'); assert.equal(a.g.kills, 1); assert.equal(a.h.stats.kills, 1);
  const b = arena({ objective: 2 }); b.g.down(b.s[0], b.h); b.s[1].x = b.s[0].x + 20; b.s[1].y = b.s[0].y;
  run(b.g, C.REVIVE_TIME + 0.2, () => press(b.g, b.s[1], { act: 1 }));
  assert.equal(b.s[0].state, 'alive'); assert.equal(b.s[1].stats.revives, 1);
  const c = arena({ objective: 2 }); c.g.down(c.s[0], c.h); c.h.x = c.s[0].x + 20; c.h.y = c.s[0].y;
  run(c.g, C.FINISH_TIME + 0.2, () => press(c.g, c.h, { act: 1 })); assert.equal(c.s[0].state, 'dead');
});
test('round ends: objective met = hunters, time up = survivors', () => {
  const a = arena({ objective: 1 }); a.g.down(a.s[0], a.h); run(a.g, 20); assert.equal(a.g.over.winner, 'hunters');
  const b = arena(); run(b.g, 200); assert.equal(b.g.over.winner, 'survivors'); assert.ok(b.s[0].stats.survived);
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
test('role rotation is fair', () => {
  for (const n of [3, 5, 8, 10]) {
    const r = new Room('TEST', () => {});
    for (let i = 0; i < n; i++) r.add('P' + i, true);
    for (let k = 0; k < 7; k++) { r.nextRound(); const c = r.members.map((m) => m.hunts); assert.ok(Math.max(...c) - Math.min(...c) <= 1); assert.equal(r.game.hunters.length, n >= 7 ? 2 : 1); assert.ok(r.round.objective >= 1 && r.round.objective <= r.game.survivors.length); }
  }
});
