import { C, MAPS, WEATHER } from '../shared/constants.js';
import { Game } from './game.js';
import { DIFF_IDS, diffOf } from '../shared/difficulty.js';

/*
 * Rooms, lobby, match flow and scoring. Works with any connection object that has send(obj),
 * so the WebSocket server and the in-app Practice mode share this file.
 *
 * Client -> server: create, join, ready, config, addBot, removeBot, start, lobby, leave, i (input)
 * Server -> client: joined, err, room, round, s (snapshot), roundEnd, matchEnd, pong
 */
const BOT_NAMES = ['Ash', 'Raven', 'Moth', 'Crow', 'Wisp', 'Ember', 'Thorn', 'Shade', 'Dusk', 'Hollow', 'Grim', 'Fern'];
const ROUND_CHOICES = [1, 3, 5, 7];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const token = () => Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join('');
const cleanName = (n) => String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) || 'Player';
const now = () => performance.now();

export class Rooms {
  constructor() { this.rooms = new Map(); }

  open(conn) { conn.room = null; conn.pid = 0; }
  close(conn) { if (conn.room) conn.room.disconnect(conn); conn.room = null; }

  message(conn, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return conn.send({ t: 'pong', c: m.c });
    if (m.t === 'create') {
      if (conn.room) this.close(conn);
      if (this.rooms.size >= 50) return conn.send({ t: 'err', msg: 'The server is full' });
      let code;
      do code = Array.from({ length: 4 }, () => pick('ABCDEFGHJKLMNPQRSTUVWXYZ'.split(''))).join(''); while (this.rooms.has(code));
      const room = new Room(code, () => this.rooms.delete(code));
      this.rooms.set(code, room);
      return room.join(conn, m);
    }
    if (m.t === 'join') {
      if (conn.room) this.close(conn);
      const room = this.rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return conn.send({ t: 'err', msg: 'No room with that code' });
      return room.join(conn, m);
    }
    if (conn.room) conn.room.message(conn, m);
  }
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code; this.onEmpty = onEmpty;
    this.members = []; this.nextId = 1; this.hostId = 0;
    this.cfg = { map: 'random', rounds: 3, diff: 'normal', side: 'random' };
    this.hunterIds = []; this.wins = { survivors: 0, hunters: 0 };
    this.phase = 'lobby'; this.roundNo = 0; this.game = null; this.timer = null;
  }
  human(m) { return !m.bot; }
  get(id) { return this.members.find((m) => m.id === id); }
  send(m, obj) { if (m.conn) m.conn.send(obj); }
  all(obj) { for (const m of this.members) this.send(m, obj); }

  join(conn, { name, token: tok }) {
    let m = tok && this.members.find((x) => !x.bot && x.token === tok);
    if (m) { // reconnect
      if (m.conn && m.conn !== conn) { const old = m.conn; m.conn = null; old.room = null; old.send({ t: 'kicked', msg: 'You joined from another device' }); }
      clearTimeout(m.dropT); m.conn = conn;
    } else {
      if (this.phase !== 'lobby') return conn.send({ t: 'err', msg: 'That match has already started' });
      if (this.members.length >= C.MAX_PLAYERS) return conn.send({ t: 'err', msg: 'That room is full' });
      m = this.add(cleanName(name), false); m.conn = conn; m.token = token();
      if (!this.hostId) this.hostId = m.id;
    }
    conn.room = this; conn.pid = m.id;
    this.send(m, { t: 'joined', code: this.code, id: m.id, token: m.token });
    this.sync();
    if (this.game) {
      const p = this.game.players.get(m.id);
      if (p) { p.bot = false; p.queue.length = 0; p.ack = 0; }
      this.send(m, this.roundMsg(m));
    }
  }
  add(name, bot) {
    const used = new Set(this.members.map((m) => m.color));
    let color = 0; while (used.has(color)) color++;
    const m = { id: this.nextId++, name, bot, color, ready: bot, conn: null, pts: 0, kills: 0, revives: 0 };
    this.members.push(m);
    return m;
  }
  disconnect(conn) {
    const m = this.get(conn.pid);
    if (!m || m.conn !== conn) return;
    m.conn = null;
    if (this.phase === 'lobby') m.ready = false;
    const p = this.game && this.game.players.get(m.id);
    if (p) p.bot = true; // a bot plays for them until they come back
    if (!this.members.some((x) => x.conn)) { // nobody connected: keep the room briefly for reconnects
      clearTimeout(this.emptyT);
      this.emptyT = setTimeout(() => { if (!this.members.some((x) => x.conn)) this.destroy(); }, 30000);
      unref(this.emptyT);
    }
    m.dropT = setTimeout(() => { if (!m.conn && this.phase === 'lobby') { this.drop(m); this.sync(); } }, 15000);
    unref(m.dropT);
    this.fixHost(); this.sync();
  }
  drop(m) {
    clearTimeout(m.dropT);
    if (m.conn) { m.conn.room = null; m.conn = null; }
    const p = this.game && this.game.players.get(m.id);
    if (p) { p.bot = true; m.bot = true; m.ready = true; } else this.members = this.members.filter((x) => x !== m);
    if (!this.members.some((x) => !x.bot)) return this.destroy();
    this.fixHost();
  }
  fixHost() {
    const h = this.get(this.hostId);
    if (h && h.conn) return;
    const n = this.members.find((m) => m.conn);
    if (n) this.hostId = n.id;
  }
  destroy() { clearInterval(this.timer); this.timer = null; clearTimeout(this.emptyT); this.game = null; this.dead = true; this.onEmpty(); }

  sync() {
    this.all({
      t: 'room', code: this.code, phase: this.phase, host: this.hostId, cfg: this.cfg,
      players: this.members.map((m) => ({ id: m.id, name: m.name, bot: m.bot, color: m.color, ready: m.ready, on: m.bot || !!m.conn })),
    });
  }

  message(conn, msg) {
    const m = this.get(conn.pid);
    if (!m) return;
    const host = m.id === this.hostId, lobby = this.phase === 'lobby';
    switch (msg.t) {
      case 'i': if (this.game && this.phase === 'play') this.game.pushInput(m.id, msg); return;
      case 'ready': if (lobby) { m.ready = !!msg.v; this.sync(); } return;
      case 'config':
        if (!host || !lobby) return;
        if (msg.map === 'random' || MAPS.some((x) => x.id === msg.map)) this.cfg.map = msg.map;
        if (ROUND_CHOICES.includes(msg.rounds)) this.cfg.rounds = msg.rounds;
        if (DIFF_IDS.includes(msg.diff)) this.cfg.diff = msg.diff;
        if (['random', 'survivor', 'hunter'].includes(msg.side)) this.cfg.side = msg.side;
        return this.sync();
      case 'addBot':
        if (!host || !lobby || this.members.length >= C.MAX_PLAYERS) return;
        this.add(pick(BOT_NAMES.filter((n) => !this.members.some((x) => x.name === n))), true);
        return this.sync();
      case 'removeBot': {
        if (!host || !lobby) return;
        const bots = this.members.filter((x) => x.bot), b = msg.id ? bots.find((x) => x.id === msg.id) : bots[bots.length - 1];
        if (b) this.members = this.members.filter((x) => x !== b);
        return this.sync();
      }
      case 'start': {
        if (!host || !lobby) return;
        if (this.members.length < C.MIN_PLAYERS) return conn.send({ t: 'err', msg: `You need at least ${C.MIN_PLAYERS} players. Add bots to fill in.` });
        if (this.members.some((x) => x.id !== m.id && !x.ready)) return conn.send({ t: 'err', msg: 'Not everyone is ready' });
        return this.startMatch();
      }
      case 'lobby': if (host && this.phase === 'results') this.toLobby(); return;
      case 'leave': {
        conn.room = null; m.conn = null;
        this.drop(m);
        if (!this.dead) this.sync();
        return;
      }
      default:
    }
  }

  // ---------- match flow ----------
  startMatch() {
    for (const m of this.members) Object.assign(m, { pts: 0, kills: 0, revives: 0, escaped: false, fell: false, gain: 0 });
    this.roundNo = 0; this.lastMap = null; this.wins = { survivors: 0, hunters: 0 };
    this.hunterIds = this.drawHunters();
    this.nextRound();
    this.last = now(); this.acc = 0;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.loop(), 1000 / C.TICK);
  }
  /** Roles are drawn once and stay for the whole match. A lone human in practice may pick a side. */
  drawHunters() {
    const n = this.members.length >= 7 ? 2 : 1;
    const humans = this.members.filter((m) => !m.bot);
    let pool = this.members.slice().sort(() => Math.random() - 0.5);
    if (humans.length === 1 && this.cfg.side !== 'random') {
      const me = humans[0], rest = pool.filter((m) => m !== me);
      pool = this.cfg.side === 'hunter' ? [me, ...rest] : [...rest, me];
    }
    return pool.slice(0, n).map((m) => m.id);
  }
  nextRound() {
    this.roundNo++;
    const mapId = this.cfg.map === 'random' ? pick(MAPS.filter((m) => m.id !== this.lastMap)).id : this.cfg.map;
    this.lastMap = mapId;
    this.round = { mapId, seed: (Math.random() * 1e9) | 0, weather: pick(['clear', ...Object.keys(WEATHER)]), difficulty: this.cfg.diff };
    this.game = new Game({
      ...this.round,
      players: this.members.map((m) => ({ id: m.id, name: m.name, color: m.color, bot: m.bot || !m.conn, role: this.hunterIds.includes(m.id) ? 'hunter' : 'survivor' })),
    });
    this.phase = 'intro'; this.wait = C.INTRO;
    this.sync();
    for (const m of this.members) this.send(m, this.roundMsg(m));
  }
  roundMsg(m) {
    const g = this.game, p = g.players.get(m.id), d = diffOf(this.round.difficulty);
    return {
      t: 'round', n: this.roundNo, of: this.cfg.rounds, ...this.round, intro: this.phase === 'intro' ? this.wait : 0, you: m.id, role: p.role,
      exit: { x: Math.round(g.exit.x), y: Math.round(g.exit.y) }, need: g.need, time: g.roundTime, head: g.head,
      diff: { id: d.id, name: d.name, switches: g.sw.length, snares: d.snares, locks: d.locks },
      // Survivors know where everything is from the first second. The hunter learns the switches and the gate, not the crates.
      switches: g.sw.map((w) => ({ x: Math.round(w.x), y: Math.round(w.y) })),
      crates: p.role === 'survivor' ? g.crates.map((c) => ({ x: Math.round(c.x), y: Math.round(c.y) })) : [],
      wins: this.wins,
      players: g.all.map((q) => ({ id: q.id, name: q.name, color: q.color, role: q.role })),
    };
  }
  loop() {
    const t = now();
    this.acc = Math.min(0.25, this.acc + (t - this.last) / 1000); this.last = t;
    while (this.acc >= C.DT && this.timer) { this.acc -= C.DT; this.step(); }
  }
  step() {
    if (this.phase === 'play') {
      this.game.tick();
      if (this.game.tickNo % C.SNAP_EVERY === 0 || this.game.over) {
        for (const m of this.members) if (m.conn) m.conn.send(this.game.snapshotFor(m.id));
        this.game.endSnapshots();
      }
      if (this.game.over) this.endRound();
      return;
    }
    this.wait -= C.DT;
    if (this.wait > 0) return;
    if (this.phase === 'intro') this.phase = 'play';
    else if (this.phase === 'roundEnd') { if (this.roundNo >= this.cfg.rounds) this.endMatch(); else this.nextRound(); } else if (this.phase === 'results') this.toLobby();
  }
  table() {
    return this.members.slice().sort((a, b) => b.pts - a.pts || b.kills - a.kills || b.revives - a.revives)
      .map((m) => ({ id: m.id, name: m.name, color: m.color, bot: m.bot, pts: m.pts, gain: m.gain || 0, kills: m.kills, revives: m.revives, out: m.escaped ? 1 : m.fell ? 2 : 0, role: this.hunterIds.includes(m.id) ? 'hunter' : 'survivor', rs: m.rs || null }));
  }
  endRound() {
    const { winner, reason } = this.game.over;
    this.wins[winner]++;
    for (const m of this.members) {
      const p = this.game.players.get(m.id);
      if (!p) continue;
      const won = (p.role === 'hunter') === (winner === 'hunters');
      const st = p.stats;
      m.gain = (won ? C.PTS_WIN : 0) + st.kills * C.PTS_KILL + st.revives * C.PTS_REVIVE + (st.escaped ? C.PTS_ESCAPE : 0)
        + Math.floor(st.repair) * C.PTS_REPAIR + st.traps * C.PTS_TRAP + st.corrupt * C.PTS_CORRUPT + (st.down || 0) * C.PTS_DOWN;
      m.rs = { repair: Math.floor(st.repair), traps: st.traps, corrupt: st.corrupt, down: st.down || 0, disarm: st.disarm || 0 };
      m.escaped = !!p.stats.escaped; m.fell = p.role === 'survivor' && !p.stats.escaped;
      m.pts += m.gain; m.kills += p.stats.kills; m.revives += p.stats.revives;
    }
    this.phase = 'roundEnd'; this.wait = C.ROUND_END;
    this.all({ t: 'roundEnd', winner, reason, n: this.roundNo, of: this.cfg.rounds, wins: this.wins, stats: this.roundStats(), table: this.table() });
  }
  /** Per-team numbers for the round summary. */
  roundStats() {
    const g = this.game;
    return { escaped: g.escaped, need: g.need, switches: g.mi.switches, of: g.sw.length, snares: g.mi.snares, kills: g.kills, downs: g.mi.downs, corrupts: g.mi.corrupts, time: Math.round(g.time) };
  }
  endMatch() {
    this.phase = 'results'; this.wait = C.RESULTS; this.game = null;
    const table = this.table(), W = this.wins;
    // The side with more round wins takes the match; a tie goes to whoever scored more.
    const side = W.survivors > W.hunters ? 'survivors' : W.hunters > W.survivors ? 'hunters' : null;
    const winners = side ? this.members.filter((m) => this.hunterIds.includes(m.id) === (side === 'hunters')).map((m) => m.id) : [table[0].id];
    this.all({ t: 'matchEnd', table, wins: W, side, winners, hunters: this.hunterIds });
  }
  toLobby() {
    clearInterval(this.timer); this.timer = null;
    this.phase = 'lobby'; this.game = null;
    for (const m of this.members.slice()) { m.ready = m.bot; if (!m.bot && !m.conn) this.drop(m); if (this.dead) return; }
    this.sync();
  }
}
function unref(t) { if (t && t.unref) t.unref(); }
