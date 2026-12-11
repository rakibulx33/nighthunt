import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';

function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`), log = [], waits = [];
  ws.on('message', (d) => { const m = JSON.parse(d); log.push(m); for (const w of waits.slice()) if (w.f(m)) { waits.splice(waits.indexOf(w), 1); w.r(m); } });
  return {
    ws, log, send: (o) => ws.send(JSON.stringify(o)), ready: new Promise((r) => ws.on('open', r)),
    wait: (f, ms = 8000) => new Promise((r, j) => { const hit = log.find(f); if (hit) return r(hit); waits.push({ f, r }); setTimeout(() => j(new Error('timed out waiting for ' + f)), ms).unref(); }),
  };
}
test('two players: create, join, ready, play, disconnect, reconnect, finish the match', { timeout: 60000 }, async () => {
  const s = await startServer(0, '127.0.0.1');
  try {
    const a = client(s.port), b = client(s.port);
    await Promise.all([a.ready, b.ready]);
    a.send({ t: 'create', name: 'Ann' });
    const ja = await a.wait((m) => m.t === 'joined');
    assert.match(ja.code, /^[A-Z]{4}$/);
    b.send({ t: 'join', code: 'ZZZZ9', name: 'Bob' });
    assert.ok(await b.wait((m) => m.t === 'err'));
    b.send({ t: 'join', code: ja.code.toLowerCase(), name: 'Bob<script>' });
    const jb = await b.wait((m) => m.t === 'joined');
    const r = await a.wait((m) => m.t === 'room' && m.players.length === 2);
    assert.equal(r.players[1].name, 'Bobscript');
    a.send({ t: 'start' }); assert.match((await a.wait((m) => m.t === 'err')).msg, /at least 3/);
    a.send({ t: 'addBot' }); a.send({ t: 'addBot' }); a.send({ t: 'config', rounds: 1, map: 'house', diff: 'hard' });
    await a.wait((m) => m.t === 'room' && m.players.length === 4 && m.cfg.rounds === 1);
    a.send({ t: 'start' }); await a.wait((m) => m.t === 'err' && /ready/.test(m.msg));
    b.send({ t: 'addBot' }); // not the host: ignored
    b.send({ t: 'ready', v: true }); await a.wait((m) => m.t === 'room' && m.players[1]?.ready);
    a.send({ t: 'start' });
    const ra = await a.wait((m) => m.t === 'round'); assert.equal(ra.mapId, 'house'); assert.equal(ra.players.length, 4);
    assert.ok(ra.switches.length >= 2 && ra.diff.id === 'hard' && ra.need >= 1 && ra.exit.x > 0, 'the objectives are known from the first second');
    await b.wait((m) => m.t === 'round');
    const s0 = await b.wait((m) => m.t === 's');
    for (let i = 1; i <= 20; i++) b.send({ t: 'i', s: i, x: 1, y: 0.2, a: 0, f: 0, e: [] });
    const s1 = await b.wait((m) => m.t === 's' && m.k === 20);
    if (ra.players.find((p) => p.id === jb.id).role === 'survivor') assert.ok(Math.hypot(s1.me.x - s0.me.x, s1.me.y - s0.me.y) > 5 || s1.me.st === 'downed', 'did not move');
    b.ws.close();
    await a.wait((m) => m.t === 'room' && m.players.find((p) => p.id === jb.id && !p.on));
    const b2 = client(s.port); await b2.ready;
    b2.send({ t: 'join', code: ja.code, token: jb.token });
    assert.equal((await b2.wait((m) => m.t === 'joined')).id, jb.id);
    await b2.wait((m) => m.t === 'round'); await b2.wait((m) => m.t === 's');
    const c = client(s.port); await c.ready; c.send({ t: 'join', code: ja.code, name: 'Late' });
    assert.match((await c.wait((m) => m.t === 'err')).msg, /already started/);
    { const g = s.rooms.rooms.get(ja.code).game; g.time = g.roundTime - 1; } // skip to the end
    const e = await a.wait((m) => m.t === 'roundEnd'); assert.ok(['hunters', 'survivors'].includes(e.winner)); assert.equal(e.table.length, 4);
    const me = await a.wait((m) => m.t === 'matchEnd', 12000); assert.ok(me.winners.length >= 1);
    a.send({ t: 'lobby' }); await a.wait((m, i) => m.t === 'room' && m.phase === 'lobby');
    for (const x of [a, b2, c]) x.ws.close();
  } finally { s.stop(); }
});
test('files outside dist are not served', async () => {
  const s = await startServer(0, '127.0.0.1');
  try { for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json']) assert.equal((await fetch(`http://127.0.0.1:${s.port}${p}`)).status, 404); } finally { s.stop(); }
});
