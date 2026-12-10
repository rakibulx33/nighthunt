import { C, COLORS, MAPS, T, TILE, WEATHER, surfaceOf } from '../shared/constants.js';
import { dist, stepMove, tileAtPx } from '../shared/util.js';
import { generateMap } from '../shared/maps.js';
import { hostStart, hostStop, loopback, native, socket } from './net.js';
import { ctl, fireEvent, init as initInput, reset as resetInput, buzz } from './input.js';
import { ambience, setMuted, sfx, stopAmbience, unlock } from './audio.js';
import { View } from './render.js';

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d = '') => { try { return localStorage.getItem('nh.' + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('nh.' + k, v); } catch { /* private mode */ } },
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PORT = 3000;
const served = !native && location.protocol === 'http:' && !!location.host && !document.documentElement.dataset.preview;

let net = null, room = null, myId = 0, session = null, practice = false, hostInfo = null, retry = 0, leaving = false;
let view = null, map = null, round = null, P = null, snap = null, pending = [], seq = 0, snaps = [], clock = null;
let ents = new Map(), errX = 0, errY = 0, acc = 0, lastT = 0, stepD = 0, beatT = 0, pulse = 0, aim = 0, curScreen = 'home', roster = {}, hideSpot = null, prev = null;

// ---------- screens ----------
function show(id) {
  curScreen = id;
  for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id;
  if (id !== 'game') { stopAmbience(); document.body.classList.remove('hunter', 'survivor', 'dead'); }
}
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function card(html) { const c = $('card'); c.hidden = !html; c.innerHTML = html || ''; }
function goHome(msg) {
  leaving = true; net?.close(); net = null; leaving = false;
  if (hostInfo) { hostStop(); hostInfo = null; }
  room = null; round = null; session = null; map = null; P = null; snap = null; practice = false;
  card(''); show('home'); joinForm(null);
  if (msg) toast(msg);
}

// ---------- connecting ----------
const name = () => { const n = $('name').value.trim() || 'Player'; store.set('name', n); return n; };
function handlers(first) {
  return {
    open: () => { if (first) net.send(first); },
    msg: onMsg,
    close: (why) => {
      if (leaving) return;
      net = null;
      if (session && session.addr && retry < 8) { retry++; toast('Connection lost. Reconnecting…'); setTimeout(reconnect, 1500); } else goHome(session ? 'Connection lost' : why);
      $('bGo').disabled = false;
    },
  };
}
function reconnect() {
  if (!session || net) return;
  const s = session;
  net = socket(s.addr, handlers({ t: 'join', code: s.code, token: s.token, name: name() }));
}
function connect(addr, first) {
  session = null; retry = 0; $('bGo').disabled = true;
  connect.addr = addr; net = socket(addr, handlers(first));
}
function startPractice() {
  practice = true; session = null; connect.addr = null;
  net = loopback(handlers({ t: 'create', name: name() }));
}
function hostGame() {
  if (native) {
    hostInfo = hostStart(PORT);
    if (!hostInfo.ok) { const e = hostInfo.err; hostInfo = null; return toast('Could not host: ' + e); }
    connect.addr = null; net = loopback(handlers({ t: 'create', name: name() }));
  } else if (served) connect(location.host, { t: 'create', name: name() });
  else joinForm('host');
}
function joinForm(mode) {
  joinForm.mode = mode;
  $('homeMain').hidden = !!mode; $('homeJoin').hidden = !mode; $('bGo').disabled = false;
  if (!mode) return;
  $('addrRow').hidden = served; $('codeRow').hidden = mode === 'host';
  $('addr').value = store.get('addr'); $('bGo').textContent = mode === 'host' ? 'Create room' : 'Join';
  $('joinHint').textContent = mode === 'host' ? 'Enter the address of a running Night Hunt server.' : served ? '' : 'Both are shown on the host\'s screen. Join the same Wi-Fi or hotspot first.';
}
function submitJoin() {
  const raw = served ? location.host : $('addr').value.trim().replace(/^\w+:\/\//, '').replace(/\/.*$/, '');
  if (!raw) return toast('Enter the host\'s address');
  if (!/^[\w.-]+(:\d+)?$/.test(raw)) return toast('That address does not look right');
  const addr = /:\d+$/.test(raw) ? raw : raw + ':' + PORT, code = $('code').value.trim().toUpperCase();
  if (joinForm.mode === 'join' && code.length !== 4) return toast('The room code has 4 letters');
  if (!served) store.set('addr', raw);
  connect(addr, joinForm.mode === 'host' ? { t: 'create', name: name() } : { t: 'join', code, name: name() });
}

// ---------- messages ----------
function onMsg(m) {
  switch (m.t) {
    case 'joined':
      myId = m.id; retry = 0; $('bGo').disabled = false;
      session = { code: m.code, token: m.token, addr: connect.addr };
      if (practice) { for (let i = 0; i < 5; i++) net.send({ t: 'addBot' }); net.send({ t: 'config', rounds: 3 }); net.send({ t: 'start' }); }
      break;
    case 'err':
      toast(m.msg); $('bGo').disabled = false;
      if (!room) goHome(m.msg);
      break;
    case 'kicked': goHome(m.msg); break;
    case 'room': room = m; if (m.phase === 'lobby') { round = null; card(''); show('lobby'); drawLobby(); if (practice && curScreen === 'lobby' && P) practice = false; } break;
    case 'round': startRound(m); break;
    case 's': onSnap(m); break;
    case 'roundEnd': endRound(m); break;
    case 'matchEnd': endMatch(m); break;
    default:
  }
}
function drawLobby() {
  const host = room.host === myId, me = room.players.find((p) => p.id === myId), local = !session?.addr;
  $('lCode').textContent = room.code;
  const addr = hostInfo ? hostInfo.ips.map((ip) => ip).join('\n') || 'Turn on Wi-Fi or hotspot' : session?.addr;
  $('lAddrBox').hidden = local && !hostInfo; $('lAddr').textContent = addr || '';
  $('lPlayers').innerHTML = room.players.map((p) => `<li class="${p.on ? '' : 'off'}"><i style="background:${COLORS[p.color]}"></i><span>${esc(p.name)}${p.id === myId ? ' (you)' : ''}</span><em class="${p.ready || p.id === room.host ? 'ok' : ''}">${p.id === room.host ? 'host' : p.bot ? 'bot' : !p.on ? 'away' : p.ready ? 'ready' : '…'}</em></li>`).join('');
  $('hostBots').hidden = !host;
  $('cMap').value = room.cfg.map; $('cRounds').value = String(room.cfg.rounds); $('cMap').disabled = $('cRounds').disabled = !host;
  const n = room.players.length, waiting = room.players.filter((p) => !p.ready && p.id !== room.host).length, b = $('bReady');
  b.textContent = host ? 'Start match' : me?.ready ? 'Not ready' : 'Ready';
  b.disabled = host && (n < C.MIN_PLAYERS || waiting > 0);
  $('lHint').textContent = n < C.MIN_PLAYERS ? `Need at least ${C.MIN_PLAYERS} players. Bots count.` : waiting ? `Waiting for ${waiting} player${waiting > 1 ? 's' : ''} to get ready` : host ? `${n} players. ${n >= 7 ? '2 hunters' : '1 hunter'} each round.` : 'Waiting for the host to start';
}

// ---------- rounds ----------
function startRound(m) {
  round = m; pending = []; seq = 0; snaps = []; clock = null; ents = new Map(); snap = null; prev = null; errX = errY = 0; acc = 0; pulse = 0;
  roster = {}; m.players.forEach((p, i) => { roster[p.id] = { ...p, i }; });
  resetInput(); unlock();
  show('game');
  document.body.classList.remove('dead'); document.body.classList.toggle('hunter', m.role === 'hunter'); document.body.classList.toggle('survivor', m.role !== 'hunter');
  map = generateMap(m.mapId, m.seed);
  view ??= new View($('cv'));
  view.resize(); view.setMap(map, m.weather);
  P = null;
  $('feed').innerHTML = ''; $('banner').textContent = ''; $('bSneak').classList.remove('lit');
  const hunter = m.role === 'hunter', n = m.objective, mates = m.players.filter((p) => p.role === m.role && p.id !== m.you).map((p) => esc(p.name));
  card(m.intro ? `<div class="panel"><div class="sub">Round ${m.n} of ${m.of} · ${esc(map.name)} · ${WEATHER[m.weather].name}</div><div class="role ${hunter ? 'h' : 's'}">${hunter ? 'HUNTER' : 'SURVIVOR'}</div>
    <div class="goal">${hunter ? `Eliminate <b>${n}</b> survivor${n > 1 ? 's' : ''} in ${fmt(m.roundTime)}` : `Survive for ${fmt(m.roundTime)}<br><small class="sub">The hunter needs ${n} of you</small>`}</div>
    <div class="sub">${hunter ? 'Watch for sound rings. Search lockers and bushes.' : 'Stand still in bushes, or hide in lockers. Running is loud.'}</div>${mates.length ? `<div class="sub">With: ${mates.join(', ')}</div>` : ''}</div>` : '');
  ambience(m.weather);
  if (hunter) sfx.sensor(); else sfx.heart(0.6);
  hudStatic();
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function table(rows, gain) {
  return `<table><tr><th>Player</th>${gain ? '<th>Round</th>' : ''}<th>Kills</th><th>Revives</th><th>Points</th></tr>${rows.map((r) => `<tr class="${r.id === myId ? 'me' : ''}"><td><i style="background:${COLORS[r.color]}"></i>${esc(r.name)}</td>${gain ? `<td>+${r.gain}</td>` : ''}<td>${r.kills}</td><td>${r.revives}</td><td>${r.pts}</td></tr>`).join('')}</table>`;
}
function endRound(m) {
  const mine = round && (round.role === 'hunter') === (m.winner === 'hunters');
  (mine ? sfx.win : sfx.lose)(); stopAmbience(); resetInput();
  card(`<div class="panel"><div class="sub">Round ${m.n} of ${m.of}</div><h2 class="${m.winner === 'hunters' ? 'h' : 's'}">${m.winner === 'hunters' ? 'Hunters win' : 'Survivors win'}</h2><div class="sub">${esc(m.reason)}</div>${table(m.table, true)}</div>`);
}
function endMatch(m) {
  const won = m.winners.includes(myId), host = room?.host === myId;
  (won ? sfx.win : sfx.lose)();
  const names = m.table.filter((r) => m.winners.includes(r.id)).map((r) => esc(r.name)).join(' & ');
  card(`<div class="panel"><div class="sub">Match over</div><h2>${won ? 'You win!' : names + ' wins'}</h2>${table(m.table)}${host ? '<button class="big red" id="bAgain">Back to lobby</button>' : '<p class="hint">Waiting for the host</p>'}<button class="link" id="bOut">Leave</button></div>`);
  $('bAgain')?.addEventListener('click', () => { practice = false; net.send({ t: 'lobby' }); });
  $('bOut').addEventListener('click', quit);
}
function quit() { net?.send({ t: 'leave' }); setTimeout(() => goHome(), 60); }

// ---------- snapshots ----------
function onSnap(s) {
  if (!map || !round) return;
  if (!snap) card('');
  const now = performance.now(), est = now - s.T * (1000 / C.TICK);
  clock = clock === null || Math.abs(est - clock) > 400 ? est : clock + (est - clock) * (est < clock ? 0.5 : 0.04);
  prev = snap; snap = s; snaps.push(s); if (snaps.length > 12) snaps.shift();
  map.open.fill(0); for (const i of s.od) map.open[i] = 1;

  const me = s.me, spectating = me.i !== myId || s.dead;
  const r = roster[me.i];
  if (!P || P.i !== me.i || spectating) {
    P = { ...(P && P.i === me.i ? P : { phase: 0, rx: me.x, ry: me.y, moved: 0 }), i: me.i, role: r.role, color: r.color, x: me.x, y: me.y };
    if (spectating) aim = me.a;
  }
  // Take the server's state, then replay the inputs it has not seen yet.
  const ox = P.x + errX, oy = P.y + errY;
  pending = pending.filter((i) => i.s > s.k);
  Object.assign(P, { x: me.x, y: me.y, state: me.st, hidden: me.hid, frozen: me.fr, listen: !!me.li, stam: me.stam, lock: me.lock, delay: me.delay });
  if (!spectating) for (const i of pending) stepMove(map, P, i, C.DT);
  errX = ox - P.x; errY = oy - P.y;
  if (Math.hypot(errX, errY) > 60) errX = errY = 0;

  hideSpot = null;
  if (me.nh && !spectating) { let bd = 1e9; for (const h of map.hides) { const d = dist(P.x, P.y, (h.x + 0.5) * TILE, (h.y + 0.5) * TILE); if (d < bd) { bd = d; hideSpot = h; } } }
  for (const n of s.n || []) { view.addNoise(n); sfx.noise(n.k, n.v, (n.x - P.x) / 300); if (n.k === 'shot') view.shake = 0.5; }
  for (const e of s.ev || []) onEvent(e, spectating);
  if (round.role !== 'hunter' && (s.n || []).some((n) => n.k === 'step' && n.v > 0.3)) pulse = Math.max(pulse, 0.6);
  document.body.classList.toggle('dead', !!s.dead);
  hud(s, spectating);
}
function onEvent(e, spectating) {
  switch (e.k) {
    case 'feed': { const d = document.createElement('div'); d.textContent = e.msg; $('feed').append(d); setTimeout(() => d.remove(), 5000); while ($('feed').children.length > 4) $('feed').firstChild.remove(); break; }
    case 'shot': view.addShot(e); if (round.role === 'hunter') sfx.shot(0.7); break;
    case 'stone': view.addThrow(e); break;
    case 'thunder': sfx.thunder(); break;
    case 'found': sfx.found(); buzz(120); if (round.role !== 'hunter') banner('You have been found!', true); else banner('Found someone!'); break;
    case 'nothing': sfx.nothing(); banner('Nothing here'); break;
    case 'hurt': sfx.hurt(); buzz([200, 80, 200]); view.shake = 1; banner('You are down! A teammate can revive you', true); break;
    case 'dead': sfx.kill(); buzz(400); banner('You were eliminated', true); break;
    case 'kill': sfx.kill(); break;
    case 'reload': sfx.reload(); break;
    case 'empty': sfx.empty(); banner('Out of ammo. Grab them with SEARCH'); break;
    default:
  }
  void spectating;
}
function banner(msg, bad) { const b = $('banner'); b.textContent = msg; b.classList.toggle('bad', !!bad); clearTimeout(banner.t); banner.t = setTimeout(() => { b.textContent = ''; }, 2200); }

// ---------- HUD ----------
function hudStatic() {
  $('hRound').textContent = `Round ${round.n}/${round.of} · ${map.name}`;
  $('hTeam').innerHTML = round.players.filter((p) => p.role === 'survivor').map((p) => `<i data-i="${roster[p.id].i}" title="${esc(p.name)}" style="background:${COLORS[p.color]}"></i>`).join('');
  $('hObj').textContent = ''; $('hTimer').textContent = fmt(round.roundTime); $('hTimer').classList.remove('low');
  $('sTag').textContent = '';
}
function label(id, text, small) { const b = $(id), html = small === undefined ? text : `${text}<small>${small}</small>`; if (b.dataset.h !== html) { b.dataset.h = html; b.innerHTML = html; } }
function hud(s, spectating) {
  const me = s.me, hunter = round.role === 'hunter';
  $('hTimer').textContent = fmt(Math.ceil(s.tm)); $('hTimer').classList.toggle('low', s.tm < 20);
  $('hObj').textContent = hunter ? `Eliminate ${round.objective} (${s.kl}/${round.objective})` : `Stay alive · lost ${s.kl}/${round.objective}`;
  for (const i of $('hTeam').children) { const st = s.st[+i.dataset.i]; i.className = st === 1 ? 'd' : st === 2 ? 'x' : ''; }
  if (s.hs > 0) { const n = Math.ceil(s.hs); if (hud.n !== n) { hud.n = n; banner(hunter ? `You wake up in ${n}` : `Hide! The hunter wakes in ${n}`); sfx.click(); } } else if (hud.n) { hud.n = 0; banner(hunter ? 'Hunt.' : 'The hunter is loose', !hunter); sfx.heart(0.8); }
  const tag = $('sTag');
  if (s.dead) { tag.textContent = s.spec ? `Watching ${roster[s.spec].name}` : 'Eliminated'; tag.style.color = '#8d929c'; label('bAct', 'NEXT'); } else if (!hunter) {
    const [t, c] = me.st === 'downed' ? ['DOWN', '#ff6a5f'] : me.exp > 0 ? ['EXPOSED', '#ff6a5f'] : me.con ? ['HIDDEN', '#7ee081'] : ['', ''];
    tag.textContent = t; tag.style.color = c;
    const pal = s.e.some((e) => e.f & 2 && dist(e.x, e.y, me.x, me.y) < C.TOUCH_REACH);
    label('bAct', me.hid ? 'LEAVE' : pal ? 'REVIVE' : 'HIDE', pal && !me.hid ? 'hold' : undefined);
    $('bAct').classList.toggle('cd', !me.hid && !pal && !me.nh);
    label('bThrow', 'STONE', me.stn); $('bThrow').classList.toggle('cd', !me.stn || me.hid);
  } else {
    tag.textContent = me.li ? 'LISTENING' : !me.lt ? 'LIGHT OFF' : ''; tag.style.color = '#ffd166';
    const prey = s.e.some((e) => e.f & 2 && dist(e.x, e.y, me.x, me.y) < C.TOUCH_REACH), open = s.e.some((e) => !roster[e.i]?.role.startsWith('h') && !(e.f & 2) && dist(e.x, e.y, me.x, me.y) < C.TOUCH_REACH);
    label('bAct', prey ? 'FINISH' : open ? 'GRAB' : 'SEARCH', prey ? 'hold' : undefined); $('bAct').classList.remove('cd');
    $('sAmmo').textContent = me.rl > 0 ? 'reloading…' : `${'▮'.repeat(me.am)}${'▯'.repeat(C.MAG - me.am)} +${me.rs}`;
    label('bSensor', 'SENSOR', me.sc > 0 ? Math.ceil(me.sc) : undefined); $('bSensor').classList.toggle('cd', me.sc > 0);
    $('bListen').classList.toggle('lit', !!me.li); $('bLight').classList.toggle('lit', !!me.lt);
    if (prev && prev.me.sc < me.sc - 5) { hud.sens = performance.now(); sfx.sensor(); }
  }
  const surv = !hunter && !s.dead;
  $('sStam').hidden = $('sNoise').hidden = !surv; $('sAmmo').hidden = !hunter;
  if (surv) { $('sStam').firstElementChild.style.width = me.stam + '%'; $('sStam').classList.toggle('lock', me.lock); $('sNoise').querySelector('i').style.width = Math.min(100, me.loud / 2.8) + '%'; }
  void spectating;
}

// ---------- frame loop ----------
function tickInput() {
  const me = snap.me, spect = me.i !== myId || snap.dead;
  if (!spect) {
    if (ctl.mouse && round.role === 'hunter') { const [sx, sy] = view.screen(P.x, P.y); aim = Math.atan2(ctl.mouse.y - sy, ctl.mouse.x - sx); document.body.classList.add('mouse'); } else if (ctl.aiming) aim = Math.atan2(ctl.aimY, ctl.aimX);
    else if (Math.hypot(ctl.mx, ctl.my) > 0.15) {
      const want = Math.atan2(ctl.my, ctl.mx); let d = (want - aim) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      aim += round.role === 'hunter' ? Math.max(-0.2, Math.min(0.2, d)) : d;
    }
  }
  const q3 = (v) => Math.round(v * 1000) / 1000;
  const i = { s: ++seq, mx: q3(ctl.mx), my: q3(ctl.my), spr: ctl.sprint ? 1 : 0, snk: ctl.sneak ? 2 : 0 };
  net.send({ t: 'i', s: i.s, x: i.mx, y: i.my, a: q3(aim), f: (ctl.sprint ? 1 : 0) | (ctl.sneak ? 2 : 0) | (ctl.act ? 4 : 0), e: ctl.events.splice(0) });
  if (spect) return;
  pending.push(i); if (pending.length > 60) pending.shift();
  const x0 = P.x, y0 = P.y;
  P.px = x0; P.py = y0;
  stepMove(map, P, i, C.DT);
  const d = dist(x0, y0, P.x, P.y); stepD += d; P.phase += d * 0.22;
  if (stepD > C.STRIDE) { stepD = 0; if (!(ctl.sneak && round.role !== 'hunter') && !P.listen) { const t = tileAtPx(map, P.x, P.y); if (t === T.GLASS) sfx.noise('glass', 0.6, 0); else if (t === T.BUSH) sfx.noise('rustle', 0.3, 0); else sfx.step(surfaceOf(t), P.sprinting ? 0.35 : 0.14); } }
}
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - lastT) / 1000 || 0.016); lastT = t;
  if (curScreen !== 'game' || !snap || !P || !net) return;
  acc = Math.min(0.2, acc + dt);
  while (acc >= C.DT) { acc -= C.DT; tickInput(); }
  const k = Math.exp(-dt * 12); errX *= k; errY *= k;
  const spect = snap.me.i !== myId || snap.dead, f = acc / C.DT;
  let mx, my;
  if (spect) { const q = 1 - Math.exp(-dt * 10); P.rx += (P.x - P.rx) * q; P.ry += (P.y - P.ry) * q; if (Math.hypot(P.x - P.rx, P.y - P.ry) > 250) { P.rx = P.x; P.ry = P.y; } mx = P.rx; my = P.ry; } else {
    // Draw between the last two fixed steps, so movement is smooth at any frame rate.
    const bx = P.px ?? P.x, by = P.py ?? P.y, jump = dist(bx, by, P.x, P.y) > 20;
    mx = (jump ? P.x : bx + (P.x - bx) * f) + errX; my = (jump ? P.y : by + (P.y - by) * f) + errY; P.rx = mx; P.ry = my;
  }

  // Other players: interpolate slightly in the past.
  const rt = (performance.now() - clock) / (1000 / C.TICK) - (session?.addr ? 4.5 : 2.5);
  let a = snaps[0], b = snaps[snaps.length - 1];
  for (let i = 0; i < snaps.length - 1; i++) if (snaps[i].T <= rt && snaps[i + 1].T >= rt) { a = snaps[i]; b = snaps[i + 1]; break; }
  if (rt >= b.T || a.T > rt) a = b;
  const u = a === b ? 1 : (rt - a.T) / (b.T - a.T);
  const seen = new Set();
  for (const e of b.e) {
    const o = a.e.find((q) => q.i === e.i) || e; seen.add(e.i);
    let d = (e.a - o.a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
    const x = o.x + (e.x - o.x) * u, y = o.y + (e.y - o.y) * u, was = ents.get(e.i), r = roster[e.i];
    const mv = was ? dist(was.x, was.y, x, y) : 0;
    ents.set(e.i, { ...e, x, y, a: o.a + d * u, alpha: Math.min(1, (was?.alpha || 0) + dt * 7), phase: (was?.phase || 0) + (mv < 30 ? mv * 0.22 : 0), hunter: r.role === 'hunter', color: r.color, name: r.name });
  }
  for (const [id, e] of ents) if (!seen.has(id)) { e.alpha -= dt * 5; if (e.alpha <= 0) ents.delete(id); }

  // Heartbeat, only from what you can already see or hear.
  if (round.role !== 'hunter' && !snap.dead) {
    let near = 1e9; for (const e of ents.values()) if (e.hunter) near = Math.min(near, dist(e.x, e.y, mx, my));
    const fear = Math.max(near < 340 ? 1 - near / 340 : 0, pulse * 0.7);
    beatT -= dt; if (fear > 0.05 && beatT <= 0) { beatT = 1.1 - fear * 0.6; sfx.heart(0.25 + fear * 0.6); pulse = Math.max(pulse, fear); if (fear > 0.6) buzz(25); }
  }
  pulse = Math.max(0, pulse - dt * 0.8);
  const me = snap.me, sensorT = hud.sens ? C.SENSOR_TIME - (performance.now() - hud.sens) / 1000 : 0;
  view.draw({
    me: { ...me, x: mx, y: my, a: spect ? me.a : aim, role: P.role, color: P.color, phase: P.phase }, ents: [...ents.values()],
    prints: snap.fp || [], blips: snap.bl || [], pings: snap.pg || [], flares: snap.fl || [], flash: snap.lf || 0, hideSpot, time: t / 1000, dt, names: roster, sensorT,
    pulse: me.st === 'downed' ? 0.8 : pulse,
  });
}

// ---------- start-up ----------
function setup() {
  $('name').value = store.get('name', '');
  $('cMap').innerHTML = '<option value="random">Random</option>' + MAPS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
  const click = (id, f) => $(id).addEventListener('click', () => { unlock(); sfx.click(); f(); });
  click('bPractice', () => { fullscreen(); startPractice(); }); click('bHost', () => { fullscreen(); hostGame(); }); click('bJoin', () => joinForm('join')); click('bBack', () => joinForm(null)); click('bGo', () => { fullscreen(); submitJoin(); });
  click('bHow', () => { $('how').hidden = false; }); click('bHowOk', () => { $('how').hidden = true; });
  click('bLeave', quit); click('bBotAdd', () => net?.send({ t: 'addBot' })); click('bBotDel', () => net?.send({ t: 'removeBot' }));
  click('bReady', () => { const me = room.players.find((p) => p.id === myId); net?.send(room.host === myId ? { t: 'start' } : { t: 'ready', v: !me.ready }); });
  $('cMap').addEventListener('change', (e) => net?.send({ t: 'config', map: e.target.value }));
  $('cRounds').addEventListener('change', (e) => net?.send({ t: 'config', rounds: +e.target.value }));
  for (const id of ['code', 'addr']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') submitJoin(); });
  let mute = store.get('mute') === '1'; const setM = () => { setMuted(mute); $('bMute').classList.toggle('off', mute); store.set('mute', mute ? '1' : '0'); }; setM();
  click('bMute', () => { mute = !mute; setM(); });
  let armed = 0; click('bQuit', () => { if (performance.now() - armed < 2500) quit(); else { armed = performance.now(); toast('Tap ✕ again to leave the match'); } });
  initInput(() => round?.role, () => curScreen === 'game' && !!snap);
  // The phone's back button, called by the Android app. Returns true if handled.
  window.__nhBack = () => { if (!$('how').hidden) { $('how').hidden = true; return true; } if (curScreen === 'game') { $('bQuit').click(); return true; } if (curScreen === 'lobby') { quit(); return true; } if (joinForm.mode) { joinForm(null); return true; } return false; };
  addEventListener('resize', () => view?.resize());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); });
  addEventListener('error', (e) => toast('Error: ' + e.message));
  requestAnimationFrame(frame);
}
function fullscreen() {
  if (native || document.documentElement.dataset.preview) return;
  try { document.documentElement.requestFullscreen?.()?.then(() => screen.orientation?.lock?.('landscape')?.catch(() => {})).catch(() => {}); } catch { /* not allowed here */ }
}
void fireEvent;
setup();
