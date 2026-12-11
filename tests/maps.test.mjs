import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mainRegion } from '../shared/maps.js';
import { findPath } from '../shared/path.js';
import { MAPS, T, solid } from '../shared/constants.js';
import { collides } from '../shared/util.js';

for (const { id } of MAPS) {
  test(`map ${id}: connected, enough hiding places, usable spawns (25 seeds)`, () => {
    for (let seed = 1; seed <= 25; seed++) {
      const m = generateMap(id, seed * 7919);
      assert.equal(mainRegion(m).regions, 1, `seed ${seed}: more than one region`);
      assert.ok(m.lost < 60, `seed ${seed}: sealed ${m.lost} tiles`);
      const bushes = m.tiles.filter((t) => t === T.BUSH).length;
      assert.ok(m.hides.length >= 6, `hides ${m.hides.length}`);
      assert.ok(m.hides.length * 2 + bushes >= 40, `cover ${m.hides.length} + ${bushes}`);
      assert.ok(m.spawns.length >= 12, `spawns ${m.spawns.length}`);
      for (const s of m.spawns) assert.ok(!collides(m, s.x, s.y, 11));
      for (let x = 0; x < m.w; x++) assert.ok(solid(m.tiles[x]) && solid(m.tiles[(m.h - 1) * m.w + x]), 'open border');
      for (let y = 0; y < m.h; y++) assert.ok(solid(m.tiles[y * m.w]) && solid(m.tiles[y * m.w + m.w - 1]), 'open border');
      assert.ok(m.exits.length >= 1, 'no exit');
      for (const e of m.exits) {
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) assert.ok(!solid(m.tiles[(e.ty + j) * m.w + e.tx + i]), 'exit blocked');
        assert.ok(!collides(m, e.x, e.y, 11));
      }
      assert.equal(m.switches.length, 6, 'switch spots'); assert.ok(m.traps.length >= 3, 'trap crate spots');
      for (const w of [...m.switches, ...m.traps]) { assert.ok(!collides(m, w.x, w.y, 11), 'object inside a wall'); assert.ok(findPath(m, m.spawns[0].x, m.spawns[0].y, w.x, w.y), 'unreachable object'); }
      const a = m.spawns[0];
      for (const e of m.exits) assert.ok(findPath(m, a.x, a.y, e.x, e.y), 'no path to an exit');
      for (const s of m.spawns.slice(1)) assert.ok(findPath(m, a.x, a.y, s.x, s.y), 'no path between spawns');
    }
  });
}
test('same id and seed give the same map', () => {
  for (const { id } of MAPS) assert.deepEqual(generateMap(id, 5).tiles, generateMap(id, 5).tiles);
});
