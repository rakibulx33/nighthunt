// Runs the APK's own Java GameServer on a desktop JVM and plays a match through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { WebSocket } from 'ws';

const hasJava = spawnSync('javac', ['-version']).status === 0;
const root = path.join(import.meta.dirname, '..');

test('APK host: page, sockets and a match through the Java server', { skip: !hasJava && 'javac is not installed', timeout: 90000 }, async () => {
  const out = mkdtempSync(path.join(tmpdir(), 'nh-'));
  const st = path.join(root, 'tests/java-stubs');
  execFileSync('javac', ['-d', out, `${st}/android/util/Base64.java`, `${st}/org/json/JSONArray.java`, `${st}/app/nighthunt/MainActivity.java`, path.join(root, 'android/src/app/nighthunt/GameServer.java')]);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const jvm = spawn('java', ['-cp', out, 'app.nighthunt.MainActivity', String(port)], { stdio: ['pipe', 'pipe', 'inherit'] });
  jvm.stdin.on('error', () => {}); // writes after the JVM is killed
  // Stand in for the WebView: load the real client/net.js with a fake window.NightHost.
  globalThis.window = { NightHost: { start: () => JSON.stringify({ ok: true, ips: [], port }), stop() {}, send: (id, t) => jvm.stdin.write(id + ' ' + t + '\n') } };
  const { hostStart, loopback } = await import('../client/net.js');
  try {
    await new Promise((r) => {
      createInterface({ input: jvm.stdout }).on('line', (l) => { if (l === 'READY') return r(); (0, eval)(l); });
    });
    hostStart(port);
    const hostLog = []; let code;
    const host = loopback({ open() {}, msg: (m) => { hostLog.push(m); if (m.t === 'joined') code = m.code; }, close() {} });
    host.send({ t: 'create', name: 'Host' });
    await until(() => code);

    assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), '<h1>hi</h1>');
    assert.equal((await fetch(`http://127.0.0.1:${port}/../secret`)).status, 404);

    const guests = [];
    for (let i = 0; i < 4; i++) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`), g = { ws, log: [], s: 0 };
      ws.on('message', (d) => { const m = JSON.parse(d); g.log.push(m); if (m.t === 's') ws.send(JSON.stringify({ t: 'i', s: ++g.s, x: 1, y: 0, a: 0, f: 0, e: [] })); });
      await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
      ws.send(JSON.stringify({ t: 'join', code, name: `Güest "${i}" ✓` })); // quotes and non-ASCII
      ws.send(JSON.stringify({ t: 'ready', v: true }));
      guests.push(g);
    }
    await until(() => hostLog.some((m) => m.t === 'room' && m.players.length === 5 && m.players.filter((p) => p.ready).length === 4));
    assert.equal(hostLog.at(-1).players[1].name, 'Güest 0');
    host.send({ t: 'config', rounds: 1 }); host.send({ t: 'start' });
    await until(() => guests.every((g) => g.log.filter((m) => m.t === 's').length > 60), 20000);
    const last = guests[0].log.at(-1); assert.ok(last.k > 20, 'inputs reach the game, ack ' + last.k);

    // Rude clients must not take the host down.
    for (const junk of ['GET / HTTP/1.1\r\nSec-WebSocket-Key: x\r\n\r\n\xff\xff\xff\xff\xff\xff\xff\xff\xff\xff', '\0\0\0\0', 'GET /' + 'a'.repeat(9000), 'POST / HTTP/1.1\r\n\r\n']) {
      const s = net.connect(port, '127.0.0.1'); s.on('error', () => {}); s.write(Buffer.from(junk, 'latin1')); await sleep(80); s.destroy();
    }
    const big = new WebSocket(`ws://127.0.0.1:${port}`); big.on('error', () => {}); await new Promise((r) => big.on('open', r));
    big.send('x'.repeat(50000)); await new Promise((r) => big.on('close', r)); // too big: dropped
    guests[3].ws.terminate(); // a guest vanishes
    await until(() => hostLog.some((m) => m.t === 'room' && m.phase !== 'lobby' && m.players.some((p) => !p.on)));
    const n = guests[0].log.length; await sleep(6000); // long enough for pings
    assert.equal(guests[0].ws.readyState, 1); assert.ok(guests[0].log.length > n + 40, 'game still running');
    for (const g of guests) g.ws.terminate();
    host.send({ t: 'leave' });
  } finally { jvm.kill(); }
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 10000) { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out: ' + f); await sleep(25); } }

test('APK client: the app joins a Node host with its own WebSocket client', { skip: !hasJava && 'javac is not installed', timeout: 60000 }, async () => {
  const { startServer } = await import('../server/index.js');
  const out = mkdtempSync(path.join(tmpdir(), 'nh-'));
  const st = path.join(root, 'tests/java-stubs');
  execFileSync('javac', ['-d', out, `${st}/android/util/Base64.java`, `${st}/ClientMain.java`, `${st}/app/nighthunt/WsClientTest.java`, path.join(root, 'android/src/app/nighthunt/WsClient.java')]);
  const srv = await startServer(0, '127.0.0.1');
  const run = (port) => {
    const p = spawn('java', ['-cp', out, 'ClientMain', '127.0.0.1', String(port)], { stdio: ['pipe', 'pipe', 'inherit'] }), lines = [];
    createInterface({ input: p.stdout }).on('line', (l) => lines.push(l));
    return { p, lines, send: (o) => p.stdin.write((typeof o === 'string' ? o : JSON.stringify(o)) + '\n') };
  };
  try {
    const c = run(srv.port);
    await until(() => c.lines.includes('OPEN'));
    c.send({ t: 'create', name: 'Gü"est ✓' });
    await until(() => c.lines.some((l) => l.startsWith('MSG') && l.includes('"joined"')));
    const joined = JSON.parse(c.lines.find((l) => l.includes('"joined"')).slice(4));
    for (let i = 0; i < 3; i++) c.send({ t: 'addBot' });
    c.send({ t: 'config', rounds: 1 }); c.send({ t: 'start' });
    await until(() => c.lines.filter((l) => l.startsWith('MSG {"t":"s"')).length > 30, 15000); // large snapshots arrive intact
    const room = JSON.parse(c.lines.findLast((l) => l.includes('"t":"room"')).slice(4));
    assert.equal(room.players[0].name, 'Güest'); // the server keeps letters and digits only
    assert.equal(joined.code.length, 4);
    c.send('x'.repeat(2000)); c.send('{not json'); // junk must not break the connection
    const n = c.lines.length; await sleep(1000); assert.ok(c.lines.length > n, 'still receiving');
    c.send('quit'); await until(() => c.lines.some((l) => l.startsWith('CLOSE')));
    await until(() => srv.rooms.rooms.size === 1);

    const refused = run(1); await until(() => c.lines && refused.lines.some((l) => l.startsWith('CLOSE')));
    assert.match(refused.lines.find((l) => l.startsWith('CLOSE')), /Could not reach/);
    const plain = (await import('node:http')).createServer((q, r) => r.end('hi')); await new Promise((r) => plain.listen(0, '127.0.0.1', r));
    const notHost = run(plain.address().port); await until(() => notHost.lines.some((l) => l.startsWith('CLOSE')));
    assert.match(notHost.lines.find((l) => l.startsWith('CLOSE')), /not a Night Hunt host/); plain.close();
    for (const x of [c, refused, notHost]) x.p.kill();
  } finally { srv.stop(); }
});
