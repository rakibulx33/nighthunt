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
      const a = m.spawns[0];
      for (const s of m.spawns.slice(1)) assert.ok(findPath(m, a.x, a.y, s.x, s.y), 'no path between spawns');
    }
  });
}
test('same id and seed give the same map', () => {
  for (const { id } of MAPS) assert.deepEqual(generateMap(id, 5).tiles, generateMap(id, 5).tiles);
});
