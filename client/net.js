import { Rooms } from '../server/rooms.js';

// Three ways to reach a game: a WebSocket, a server inside this page (Practice),
// or that same in-page server opened to the Wi-Fi by the Android app (window.NightHost).
export const native = window.NightHost || null;
let rooms = null;
const guests = new Map(); // native connection id -> connection
const clone = (o) => JSON.parse(JSON.stringify(o));

export function loopback(on) {
  rooms ??= new Rooms();
  let open = true;
  const conn = { send: (o) => { const c = clone(o); queueMicrotask(() => open && on.msg(c)); } };
  rooms.open(conn);
  queueMicrotask(() => on.open());
  return {
    local: true,
    send: (o) => { const c = clone(o); queueMicrotask(() => open && rooms.message(conn, c)); },
    close: () => { open = false; rooms.close(conn); },
  };
}

const socks = new Map(); // native socket id -> handlers
window.__nhSock = (id, type, text) => socks.get(id)?.(type, text);

/** Joins a host. The Android app uses a native socket: a web page may not open one to a LAN address. */
export function socket(addr, on) {
  if (native?.connect) {
    const m = /^(.+):(\d+)$/.exec(addr), id = m ? native.connect(m[1], +m[2]) : -1;
    if (id < 0) { setTimeout(() => on.close('Could not connect to ' + addr), 0); return { send() {}, close() {} }; }
    let dead = false;
    socks.set(id, (type, text) => {
      if (dead) return;
      if (type === 'o') on.open(); else if (type === 'm') { try { on.msg(JSON.parse(text)); } catch { /* ignore a bad message */ } } else { dead = true; socks.delete(id); on.close(text); }
    });
    return { send: (o) => { if (!dead) native.sockSend(id, JSON.stringify(o)); }, close: () => { if (!dead) { dead = true; socks.delete(id); native.sockClose(id); } } };
  }
  let ws, dead = false;
  const fail = (msg) => { if (dead) return; dead = true; clearTimeout(timer); on.close(msg); };
  const timer = setTimeout(() => { fail('No answer from ' + addr); try { ws.close(); } catch { /* not open yet */ } }, 6000);
  try { ws = new WebSocket('ws://' + addr); } catch { setTimeout(() => fail('That address does not look right'), 0); return { send() {}, close() {} }; }
  ws.onopen = () => { clearTimeout(timer); on.open(); };
  ws.onmessage = (e) => { if (!dead) on.msg(JSON.parse(e.data)); };
  ws.onerror = () => {};
  ws.onclose = () => fail('Could not reach ' + addr);
  return { send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { dead = true; clearTimeout(timer); ws.close(); } };
}

/** Let friends on the Wi-Fi reach this page's rooms. Returns {ok, ips, port, err}. */
export function hostStart(port) {
  if (!native) return { ok: false, err: 'Only the Android app can host' };
  rooms ??= new Rooms();
  guests.clear();
  window.__nhNet = (batch) => {
    for (const [type, id, data] of batch) {
      if (type === 'o') { const c = { send: (o) => native.send(id, JSON.stringify(o)) }; guests.set(id, c); rooms.open(c); continue; }
      const c = guests.get(id);
      if (!c) continue;
      if (type === 'c') { guests.delete(id); rooms.close(c); } else { try { rooms.message(c, JSON.parse(data)); } catch (e) { console.error(e); } }
    }
  };
  return JSON.parse(native.start(port));
}
export function hostStop() {
  if (native) native.stop();
  for (const c of guests.values()) rooms.close(c);
  guests.clear();
}
