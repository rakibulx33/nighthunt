import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Rooms } from './rooms.js';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

export function startServer(port = 3000, host = '0.0.0.0') {
  const rooms = new Rooms();
  const server = http.createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(DIST, path.normalize(url === '/' ? '/index.html' : url));
      if (!file.startsWith(DIST + path.sep)) throw new Error('outside dist');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  const wss = new WebSocketServer({ server, maxPayload: 4096 });
  wss.on('connection', (ws) => {
    ws._socket?.setNoDelay(true);
    ws.alive = true;
    const conn = { send: (o) => { if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(JSON.stringify(o)); } };
    rooms.open(conn);
    let n = 0, win = Date.now();
    ws.on('message', (data) => {
      const t = Date.now();
      if (t - win > 1000) { win = t; n = 0; }
      if (++n > 120) return; // flood guard
      let m; try { m = JSON.parse(data); } catch { return; }
      try { rooms.message(conn, m); } catch (e) { console.error('message failed:', e); }
    });
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => rooms.close(conn));
  });
  const beat = setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 5000);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ server, rooms, port: server.address().port, stop: () => { clearInterval(beat); for (const w of wss.clients) w.terminate(); wss.close(); server.close(); } }));
  });
}

export function lanAddresses() {
  try {
    return Object.entries(networkInterfaces()).flatMap(([name, l]) => l.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, ip: a.address })))
      .sort((a, b) => /^(wlan|ap|swlan|eth)/.test(b.name) - /^(wlan|ap|swlan|eth)/.test(a.name));
  } catch { return []; } // Android can deny interface listing
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 3000;
  startServer(port).then(() => {
    const ips = lanAddresses();
    console.log('\n  NIGHT HUNT server is running\n');
    if (ips.length) for (const { name, ip } of ips) console.log(`  Friends join at:  ${ip}:${port}   (browser: http://${ip}:${port})   [${name}]`);
    else console.log('  Could not read this phone\'s IP. Find it in Settings > Wi-Fi, then use <ip>:' + port);
    console.log(`  On this phone:    localhost:${port}\n\n  Keep this window open while you play.\n`);
  }).catch((e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is the server already running?` : e); process.exit(1); });
}
