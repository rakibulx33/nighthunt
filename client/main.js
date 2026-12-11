import { C, COLORS, MAPS, T, TILE, WEATHER, surfaceOf } from '../shared/constants.js';
import { dist, stepMove, tileAtPx } from '../shared/util.js';
import { pale } from './art.js';
import { generateMap } from '../shared/maps.js';
import { hostStart, hostStop, loopback, native, socket } from './net.js';
import { ctl, fireEvent, init as initInput, reset as resetInput, buzz, setHaptics } from './input.js';
import { ambience, setMuffle, setMuted, setTension, setVolume, sfx, stopAmbience, unlock } from './audio.js';
import { View } from './render.js';
import { DIFFS, DIFF_IDS } from '../shared/difficulty.js';
import { buildHud, fmt, updateHud } from './hud.js';
import { Minimap } from './minimap.js';
import { ICON, icon } from './icons.js';
import { BUTTONS, LAYOUT, applyLayout, editing, loadLayout, openEditor } from './layout.js';

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d = '') => { try { return localStorage.getItem('nh.' + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('nh.' + k, v); } catch { /* private mode */ } },
};
const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchUI = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const prefs = { mute: store.get('mute') === '1', vol: Math.min(100, Math.max(0, +store.get('vol', '80') || 0)), fx: store.get('fx', reduced || touchUI ? 'low' : 'full'), haptic: store.get('haptic', '1') === '1' };
function applyPrefs() {
  setMuted(prefs.mute); setVolume(prefs.vol / 100); setHaptics(prefs.haptic);
  document.body.classList.toggle('calm', prefs.fx === 'off' || reduced);
  for (const f of ['full', 'low', 'off']) document.body.classList.toggle('fx-' + f, (view?.autoFx || prefs.fx) === f);
  $('bMute').classList.toggle('off', prefs.mute);
  $('sSound').textContent = prefs.mute ? 'Off' : 'On'; $('sSound').setAttribute('aria-pressed', String(!prefs.mute));
  $('sHaptic').textContent = prefs.haptic ? 'On' : 'Off'; $('sHaptic').setAttribute('aria-pressed', String(prefs.haptic));
  $('sVol').value = prefs.vol; $('sFx').value = prefs.fx;
}
function savePrefs() { store.set('mute', prefs.mute ? '1' : '0'); store.set('vol', String(prefs.vol)); store.set('fx', prefs.fx); store.set('haptic', prefs.haptic ? '1' : '0'); applyPrefs(); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PORT = 3000;
const served = !native && location.protocol === 'http:' && !!location.host && !document.documentElement.dataset.preview;

let net = null, room = null, myId = 0, session = null, practice = false, hostInfo = null, retry = 0, leaving = false;
let view = null, map = null, round = null, P = null, snap = null, pending = [], seq = 0, snaps = [], clock = null;
let mm = null, flaresH = [], lastSurge = false, lastStage = 0, prevSk = -1, breathT = 0, ents = new Map(), errX = 0, errY = 0, acc = 0, lastT = 0, stepD = 0, beatT = 0, pulse = 0, aim = 0, curScreen = 'home', roster = {}, hideSpot = null, prev = null;

// ---------- screens ----------
function show(id) {
  curScreen = id;
  for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id;
  if (id !== 'game') { stopAmbience(); document.body.classList.remove('hunter', 'survivor', 'dead'); }
}
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function card(html) { const c = $('card'); c.hidden = !html; c.innerHTML = html || ''; }
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
/** One-time tips, shown the first time something comes up. Tap one to dismiss it. */
function hint(key, text, ms = 7000) {
  hint.seen ??= new Set();
  if (hint.seen.has(key) || store.get('h.' + key)) return;
  hint.seen.add(key); store.set('h.' + key, '1');
  const h = $('hint'); h.textContent = text; h.hidden = false;
  clearTimeout(hint.t); hint.t = setTimeout(() => { h.hidden = true; }, ms);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
    try { document.execCommand('copy'); } catch { /* blocked */ } t.remove();
  }
  toast('Copied: ' + text);
}
/** Overlays stack; the phone's back button closes the top one. */
const OVERS = ['settings', 'how', 'pause', 'layout'];
const topOver = () => OVERS.slice().reverse().find((id) => !$(id).hidden);
function setOver(id, on) { $(id).hidden = !on; if (id === 'pause' && !on) $('pLeave').textContent = 'Leave match'; }
function goHome(msg) {
  leaving = true; net?.close(); net = null; leaving = false;
  if (hostInfo) { hostStop(); hostInfo = null; }
  room = null; round = null; session = null; map = null; P = null; snap = null; practice = false;
  card(''); for (const id of OVERS) $(id).hidden = true; show('home'); joinForm(null);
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
      if (practice) { for (let i = 0; i < 5; i++) net.send({ t: 'addBot' }); net.send({ t: 'config', rounds: 3, diff: store.get('diff', 'normal'), side: store.get('side', 'random') }); net.send({ t: 'start' }); }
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
  $('lPlayers').innerHTML = room.players.map((p) => `<li class="${p.on ? '' : 'off'}"><i style="background:${pale(COLORS[p.color])};color:${pale(COLORS[p.color])}"></i><span>${esc(p.name)}${p.id === myId ? ' (you)' : ''}</span><em class="${p.ready || p.id === room.host ? 'ok' : ''}">${p.id === room.host ? 'host' : p.bot ? 'bot' : !p.on ? 'away' : p.ready ? 'ready' : '…'}</em></li>`).join('');
  $('hostBots').hidden = !host;
  const cards = $('cDiff'), want = room.cfg.diff;
  if (cards.dataset.d !== want + host) {
    cards.dataset.d = want + host;
    cards.innerHTML = DIFF_IDS.map((id, i) => `<button class="dcard ${id === want ? 'on' : ''}" data-d="${id}" ${host ? '' : 'disabled'}><b>${DIFFS[id].name}</b><span>${DIFFS[id].blurb}</span><i style="--k:${(i + 1) * 25}%"></i></button>`).join('');
    for (const b of cards.children) b.addEventListener('click', () => { sfx.click(); net?.send({ t: 'config', diff: b.dataset.d }); });
  }
  $('cMap').value = room.cfg.map; $('cRounds').value = String(room.cfg.rounds); $('cMap').disabled = $('cRounds').disabled = $('cSide').disabled = !host;
  const humans = room.players.filter((p) => !p.bot).length;
  $('cSideRow').hidden = humans !== 1; $('cSide').value = room.cfg.side || 'random';
  const n = room.players.length, waiting = room.players.filter((p) => !p.ready && p.id !== room.host).length, b = $('bReady');
  b.textContent = host ? 'Start match' : me?.ready ? 'Not ready' : 'Ready';
  b.disabled = host && (n < C.MIN_PLAYERS || waiting > 0);
  const d = DIFFS[want] || DIFFS.normal;
  $('cNote').textContent = `${d.switches} switches · ${Math.round(d.time / 60 * 10) / 10} min rounds · hunter wakes after ${d.head}s · roles are drawn once and stay for the match`;
  $('lHint').textContent = n < C.MIN_PLAYERS ? `Need at least ${C.MIN_PLAYERS} players. Bots count.` : waiting ? `Waiting for ${waiting} player${waiting > 1 ? 's' : ''} to get ready` : host ? `${n} players. ${n >= 7 ? '2 hunters' : '1 hunter'} this match.` : 'Waiting for the host to start';
}

// ---------- rounds ----------
const BTN_ICON = { bAct: 'hide', bSprint: 'run', bSneak: 'sneak', bThrow: 'stone', bTrap: 'trap', bComms: 'comms', bSurge: 'bolt', bFire: 'fire', bReload: 'reload', bSensor: 'sensor', bLight: 'light', bListen: 'listen' };
const ACT_ICON = { HIDE: 'hide', LEAVE: 'hide', REVIVE: 'revive', REPAIR: 'repair', SABOTAGE: 'bolt', DISARM: 'trap', LOCKDOWN: 'lock', FINISH: 'skull', GRAB: 'eye', SEARCH: 'eye', NEXT: 'go' };
const KEYS = { bAct: 'E', bSprint: '⇧', bSneak: 'C', bThrow: 'G', bTrap: 'T', bComms: 'Q', bSurge: '␣', bFire: '␣', bReload: 'R', bSensor: 'Q', bLight: 'F', bListen: 'X' };
function initButtons() {
  for (const id in BTN_ICON) { const b = $(id); if (!b) continue; b.dataset.key = KEYS[id] || ''; label(id, b.textContent.trim()); }
  $('bMute').innerHTML = ICON.sound; $('bMenu').innerHTML = ICON.menu;
}
function startRound(m) {
  round = m; pending = []; seq = 0; snaps = []; clock = null; ents = new Map(); snap = null; prev = null; errX = errY = 0; acc = 0; pulse = 0; flaresH = []; lastSurge = false; lastStage = 0; prevSk = -1; hud.n = 0;
  roster = {}; m.players.forEach((p, i) => { roster[p.id] = { ...p, i }; });
  resetInput(); unlock();
  show('game');
  document.body.classList.remove('dead'); document.body.classList.toggle('hunter', m.role === 'hunter'); document.body.classList.toggle('survivor', m.role !== 'hunter');
  map = generateMap(m.mapId, m.seed);
  view ??= new View($('cv'));
  view.resize(); view.art = null; // painting the map takes a moment: show the intro card first
  setTimeout(() => { if (round === m) view.setMap(map, m.weather); }, 80);
  mm ??= new Minimap($('mm')); mm.setMap(map);
  document.body.classList.toggle('fog', m.weather === 'fog');
  P = null;
  $('feed').innerHTML = ''; $('banner').textContent = ''; $('bSneak').classList.remove('lit');
  const hunter = m.role === 'hunter', svN = m.players.filter((p) => p.role === 'survivor').length, mates = m.players.filter((p) => p.role === m.role && p.id !== m.you).map((p) => esc(p.name));
  view.fade = 1; view.fadeTo = 0; $('hint').hidden = true;
  const d = m.diff;
  const goalsS = [`Restore the power at <b>${d.switches} switches</b>. Hold the action button on each. More hands repair faster.`, `Get <b>${m.need} of ${svN}</b> survivors through the gate once the siren sounds.`, `<span class="opt">Or</span> lure the hunter over <b>${d.snares} traps</b> to knock him out and open the gate at once.`];
  const goalsH = [`Stop the survivors. Keep fewer than <b>${m.need}</b> from escaping.`, `<b>Sabotage</b> a switch: hold the action button on it.`, d.locks ? `<b>Seal the gate</b> up to ${d.locks} time${d.locks > 1 ? 's' : ''} when they reach it.` : `Guard the gate. Listen for anyone working it.`];
  const tips = hunter ? ['You only see what your flashlight touches', 'Rings show sounds. Machines are loud', 'Each switch they fix makes you stronger'] : ['Sneak (C) is silent. Running is loud', 'Hide in lockers and bushes', 'Watch the minimap: the glowing spots are switches'];
  const li = (a, c) => a.map((t, i) => `<li class="${c && i === a.length - 1 && !hunter ? 'opt' : ''}">${t}</li>`).join('');
  card(m.intro ? `<div class="panel wide"><div class="sub">Round ${m.n} of ${m.of} · ${esc(map.name)} · ${WEATHER[m.weather].name}</div><div class="role ${hunter ? 'h' : 's'}">${hunter ? 'Hunter' : 'Survivor'}</div>
    <div class="chipline"><span>${esc(d.name)}</span><span>${hunter ? 'You wake in' : 'The hunter wakes in'} ${m.head}s</span><span>${fmt(m.time)} to finish</span>${m.wins && (m.wins.survivors + m.wins.hunters) ? `<span>Rounds: survivors ${m.wins.survivors} · hunters ${m.wins.hunters}</span>` : ''}</div>
    <div class="brief"><div><h4>${hunter ? 'Your hunt' : 'Mission'}</h4><ul class="goals">${li(hunter ? goalsH : goalsS, true)}</ul></div><div><h4>Tips</h4><ul class="goals">${tips.map((t) => `<li class="opt">${t}</li>`).join('')}</ul>${mates.length ? `<div class="sub" style="margin-top:6px">With: ${mates.join(', ')}</div>` : ''}</div></div></div>` : '');
  if (!hunter) setTimeout(() => { if (round === m) hint('move', touchUI ? 'Drag on the left side of the screen to move. Glowing spots are power switches.' : 'Move with W A S D. Glowing spots are power switches.'); }, (m.intro || 0) * 1000 + 600);
  ambience(m.weather);
  if (hunter) sfx.sensor(); else sfx.heart(0.6);
  hudStatic();
  applyLayout(m.role);
}
function table(rows, gain) {
  const out = (r) => (r.role === 'hunter' ? '<td>Hunter</td>' : r.out === 1 ? '<td class="esc">Escaped</td>' : r.out === 2 ? '<td class="lost">Lost</td>' : '<td>·</td>');
  return `<table><tr><th>Player</th>${gain ? '<th>Result</th><th>Round</th>' : ''}<th>Points</th></tr>${rows.map((r) => `<tr class="${r.id === myId ? 'me' : ''}"><td><i style="background:${pale(COLORS[r.color])}"></i>${esc(r.name)}</td>${gain ? `${out(r)}<td>+${r.gain}</td>` : ''}<td>${r.pts}</td></tr>`).join('')}</table>`;
}
/** A few things each player did, so a round has more to say than win or lose. */
function awards(rows) {
  const best = (f, min = 1) => { let b = null; for (const r of rows) { const v = f(r); if (v >= min && (!b || v > b.v)) b = { r, v }; } return b; };
  const list = [
    ['Most valuable', best((r) => r.gain, 1), (v) => `+${v} points`],
    ['Engineer', best((r) => r.rs?.repair || 0), (v) => `${v} switch${v > 1 ? 'es' : ''} worth of work`],
    ['Trapper', best((r) => r.rs?.traps || 0), (v) => `${v} snare${v > 1 ? 's' : ''}`],
    ['Saboteur', best((r) => r.rs?.corrupt || 0), (v) => `${v} sabotaged`],
    ['Medic', best((r) => r.revives || 0), (v) => `${v} revive${v > 1 ? 's' : ''}`],
  ].filter((a) => a[1]).slice(0, 4);
  return list.length ? `<div class="awards">${list.map(([t, b, f]) => `<div class="award"><small>${t}</small><b>${esc(b.r.name)}</b><span>${f(b.v)}</span></div>`).join('')}</div>` : '';
}
function endRound(m) {
  const hunter = round && round.role === 'hunter', mine = round && hunter === (m.winner === 'hunters'), row = m.table.find((r) => r.id === myId), st = m.stats || {};
  (mine ? sfx.win : sfx.lose)(); stopAmbience(); resetInput(); setMuffle(false); setTension(0);
  if (view) view.fadeTo = 1;
  const line = hunter ? (mine ? 'You kept them in the dark' : 'Too many got away') : row?.out === 1 ? 'You made it out' : row?.out === 2 ? 'The dark kept you' : '';
  const facts = [`${st.escaped ?? 0} of ${st.need ?? '?'} needed escaped`, `${st.switches ?? 0}/${st.of ?? '?'} switches on`, st.downs ? `${st.downs} downed` : '', st.snares ? `${st.snares} snares` : '', st.time ? `${fmt(st.time)}` : ''].filter(Boolean);
  card(`<div class="panel"><div class="sub">Round ${m.n} of ${m.of}</div><h2 class="${m.winner === 'hunters' ? 'h' : 's'}">${m.winner === 'hunters' ? 'The hunter wins' : 'Survivors escape'}</h2><div class="sub">${esc(m.reason)}</div>${line ? `<div class="res ${mine ? 'good' : 'bad'}">${line}</div>` : ''}
    <div class="score"><div class="${m.winner === 'survivors' ? 'w' : ''}"><small>Survivors</small>${m.wins?.survivors ?? 0}</div><div class="${m.winner === 'hunters' ? 'w' : ''}"><small>Hunter</small>${m.wins?.hunters ?? 0}</div></div>
    <div class="chipline">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div>${awards(m.table)}${table(m.table, true)}<p class="hint">${m.n < m.of ? 'Next round starts soon' : 'Final scores next'}</p></div>`);
}
function endMatch(m) {
  const won = m.winners.includes(myId), host = room?.host === myId;
  (won ? sfx.win : sfx.lose)();
  const side = m.side === 'hunters' ? 'The hunter' : m.side === 'survivors' ? 'The survivors' : 'Nobody';
  card(`<div class="panel"><div class="sub">Match over</div><h2>${won ? 'You win!' : m.side ? side + ' win' : 'A draw'}</h2><div class="score"><div class="${m.side === 'survivors' ? 'w' : ''}"><small>Survivors</small>${m.wins.survivors}</div><div class="${m.side === 'hunters' ? 'w' : ''}"><small>Hunter</small>${m.wins.hunters}</div></div>${table(m.table)}${host ? '<button class="big red" id="bAgain">Back to lobby</button>' : '<p class="hint">Waiting for the host</p>'}<button class="link" id="bOut">Leave</button></div>`);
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
  Object.assign(P, { x: me.x, y: me.y, state: me.st, hidden: me.hid, frozen: me.fr, listen: !!me.li, stam: me.stam, lock: me.lock, delay: me.delay, spdMult: me.sp || 1, regenMult: me.rg || 1 });
  if (!spectating) for (const i of pending) stepMove(map, P, i, C.DT);
  errX = ox - P.x; errY = oy - P.y;
  if (Math.hypot(errX, errY) > 60) errX = errY = 0;

  hideSpot = null;
  if (me.nh && !spectating) { let bd = 1e9; for (const h of map.hides) { const d = dist(P.x, P.y, (h.x + 0.5) * TILE, (h.y + 0.5) * TILE); if (d < bd) { bd = d; hideSpot = h; } } }
  for (const n of s.n || []) { view.addNoise(n); sfx.noise(n.k, n.v, (n.x - P.x) / 300); if (n.k === 'shot') view.shake = 0.5; if (n.k === 'bang') view.shake = 0.35; }
  for (const e of s.ev || []) onEvent(e, spectating);
  if (round.role !== 'hunter' && (s.n || []).some((n) => n.k === 'step' && n.v > 0.3)) pulse = Math.max(pulse, 0.6);
  document.body.classList.toggle('dead', !!s.dead);
  hud(s, spectating);
}
function onEvent(e, spectating) {
  const hunter = round.role === 'hunter', sw = (x, y) => view.addBurst(x, y, 22);
  switch (e.k) {
    case 'feed': { const d = document.createElement('div'); d.textContent = e.msg; $('feed').append(d); setTimeout(() => d.remove(), 5000); while ($('feed').children.length > 4) $('feed').firstChild.remove(); break; }
    case 'shot': view.addShot(e); if (hunter) sfx.shot(0.7); break;
    case 'stone': view.addThrow(e); break;
    case 'thunder': sfx.thunder(); break;
    case 'power': for (const q of round.switches) view.fxs.ring(q.x, q.y, '255,250,235', 260, 1.6); sfx.power(); buzz([80, 60, 160]); if (!reduced) view.shake = 0.6; banner(hunter ? 'The power is back. The gate is charging' : 'Power restored. The gate is charging'); hint('gate0', hunter ? 'Get to the gate before it opens.' : 'The gate opens soon. Head for it, quietly.'); break;
    case 'switch': sfx.switchOn(); sw(e.x, e.y); view.fxs.ring(e.x, e.y, '255,250,235', 150, 1.2); view.fxs.spark(e.x, e.y, 14); if (!hunter) banner(`Switch restored`); break;
    case 'corrupt': view.fxs.spark(e.x, e.y, 18); view.fxs.ring(e.x, e.y, '255,110,90', 120, 0.8); sfx.spark(0.9); view.shake = 0.4; sw(e.x, e.y); banner(hunter ? 'Switch sabotaged' : 'A switch was sabotaged!', !hunter); break;
    case 'flare': if (hunter) { flaresH.push({ x: e.x, y: e.y, t: 3 }); sfx.noise('machine', 0.5, (e.x - P.x) / 300); } break;
    case 'scent': flaresH.push({ x: e.x, y: e.y, t: 5, scent: true }); sfx.ping(); banner('You catch a scent'); break;
    case 'snare': view.fxs.ring(e.x, e.y, '255,120,100', 140, 0.9, 4); view.fxs.spark(e.x, e.y, 16); sfx.snap(1, (e.x - P.x) / 300); view.shake = 0.8; sw(e.x, e.y); banner(hunter ? 'Caught in a trap!' : 'The hunter is caught!', hunter); buzz(150); break;
    case 'ko': sfx.knock(); buzz([120, 60, 300]); view.shake = 1; banner(hunter ? 'You are knocked out' : 'The hunter is knocked out! Run for the gate', hunter); break;
    case 'wake': sfx.roar(); buzz([300]); view.shake = 0.8; banner(hunter ? 'You are enraged' : 'The hunter is awake and enraged!', !hunter); break;
    case 'lock': sfx.shutter(); buzz([200]); banner(hunter ? 'The gate is sealed' : 'The hunter sealed the gate!', !hunter); break;
    case 'sk': if (e.ok) { sfx.good(); } else { sfx.bang(0.8); buzz(120); banner('Missed! The machine banged', true); } break;
    case 'pick': sfx.pick(); banner('Got a trap. Set it in the dark'); hint('trap', 'Press TRAP to set it, then lure the hunter over it.'); break;
    case 'placed': sfx.place(); banner('Trap set'); break;
    case 'disarmed': sfx.place(); banner('Trap disarmed'); break;
    case 'siren': {
      sfx.siren(); buzz([120, 80, 120]); if (!reduced) view.shake = 0.5; view.fxs.ring(round.exit.x, round.exit.y, '255,244,214', 420, 2.2, 4);
      banner(hunter ? 'The gate is open. Stop them' : 'The gate is open. Run for the light');
      hint('gate', hunter ? 'Anyone standing in the gate makes noise. Listen for it.' : 'Reach the light and stand still in it until the ring fills.');
      break;
    }
    case 'escaped': sfx.escape(); buzz([60, 40, 200]); view.addBurst(P.x, P.y, 40); banner('You are out'); break;
    case 'out': if (round.exit) view.addBurst(round.exit.x, round.exit.y); sfx.ping(); break;
    case 'found': sfx.found(); buzz(120); if (!hunter) banner('You have been found!', true); else banner('Found someone!'); break;
    case 'nothing': sfx.nothing(); banner('Nothing here'); break;
    case 'hurt': sfx.hurt(); buzz([200, 80, 200]); view.shake = 1; banner('You are down! A teammate can revive you', true); break;
    case 'dead': sfx.kill(); buzz(400); banner('You were eliminated', true); break;
    case 'kill': sfx.kill(); break;
    case 'reload': sfx.reload(); break;
    case 'empty': sfx.empty(); banner('Out of ammo'); break;
    default:
  }
  void spectating;
}
function banner(msg, bad) { const b = $('banner'); b.textContent = msg; b.classList.toggle('bad', !!bad); clearTimeout(banner.t); banner.t = setTimeout(() => { b.textContent = ''; }, 2200); }

// ---------- HUD ----------
function hudStatic() {
  $('hRound').textContent = `Round ${round.n}/${round.of} · ${map.name} · ${round.diff.name}`;
  buildHud(round, roster); $('goal').textContent = ''; $('hTimer').textContent = fmt(round.time); $('hTimer').classList.remove('low');
  $('sTag').textContent = ''; $('bSurge').classList.remove('show'); $('bTrap').classList.remove('show');
}
function label(id, text, small) {
  const b = $(id); if (!b) return;
  const ic = id === 'bAct' ? (ACT_ICON[text] || 'hide') : BTN_ICON[id], html = `${ICON[ic] || ''}<span class="l">${text}</span>${small === undefined ? '' : `<small>${small}</small>`}`;
  if (b.dataset.h !== html) { b.dataset.h = html; b.innerHTML = html; }
}
const near = (a, bx, by, r) => dist(a.x, a.y, bx, by) <= r;
/** What the big action button does right now: it changes with where you stand. */
function contextAct(s, me, hunter) {
  const act = $('bAct'); let text, small, prog = 0, work = false;
  if (!hunter) {
    const w = round.switches.findIndex((q, i) => s.stg === 0 && !s.sw[i][1] && me.st === 'alive' && !me.hid && near(P, q.x, q.y, C.SW_R));
    const pal = s.e.find((e) => e.f & 2 && dist(e.x, e.y, me.x, me.y) < C.TOUCH_REACH);
    if (me.hid) text = 'LEAVE'; else if (pal) { text = 'REVIVE'; small = 'hold'; prog = pal.rv || 0; work = true; } else if (w >= 0) { text = 'REPAIR'; small = s.sw[w][2] > 1 ? `×${s.sw[w][2]}` : 'hold'; prog = s.sw[w][0]; work = true; } else text = 'HIDE';
    act.classList.toggle('cd', !me.hid && !pal && w < 0 && !me.nh);
  } else {
    const prey = s.e.some((e) => e.f & 2 && dist(e.x, e.y, me.x, me.y) < C.TOUCH_REACH), openP = s.e.some((e) => !roster[e.i]?.role.startsWith('h') && !(e.f & 2) && dist(e.x, e.y, me.x, me.y) < C.TOUCH_REACH);
    const sw = round.switches.findIndex((q, i) => s.stg === 0 && (s.sw[i][0] || s.sw[i][1]) && near(P, q.x, q.y, C.SW_R));
    const trap = (s.tr || []).some(([x, y]) => near(P, x, y, 34));
    const ex = round.exit, lock = s.stg === 2 && s.lk <= 0 && s.lu > 0 && near(P, ex.x, ex.y, C.EXIT_R + 14);
    if (prey) { text = 'FINISH'; small = 'hold'; prog = me.tp; work = true; } else if (openP) text = 'GRAB'; else if (trap) { text = 'DISARM'; small = 'hold'; prog = me.tp; work = true; } else if (lock) { text = 'LOCKDOWN'; small = 'hold'; prog = me.tp; work = true; } else if (sw >= 0) { text = 'SABOTAGE'; small = 'hold'; prog = me.tp; work = true; } else text = 'SEARCH';
    act.classList.remove('cd');
  }
  label('bAct', text, small);
  const p = work && prog > 0 ? Math.min(1, prog) : 0;
  act.classList.toggle('ring', p > 0); if (p > 0) act.style.setProperty('--p', p.toFixed(3));
  act.classList.toggle('work', work); act.classList.toggle('hunt-act', work && hunter);
}
function goalLine(s, me, hunter) {
  const stage = s.stg ?? 0, sealed = s.lk > 0, left = s.sw.filter((w) => !(hunter ? w[0] : w[1])).length;
  let text, cls = '', prog = 0;
  if (s.dead) { text = s.esc ? 'You got out' : 'You were taken'; cls = s.esc ? 'open' : 'warn'; prog = 1; } else if (hunter) {
    if (me.ko > 0) { text = `You are out cold ${Math.ceil(me.ko)}`; cls = 'warn'; } else if (me.sn > 0) { text = `You are caught in a trap ${Math.ceil(me.sn)}`; cls = 'warn'; } else if (s.hs > 0) { text = 'Waking up…'; } else if (stage === 0) { text = left ? 'Find them. Cut the power.' : 'Find them. Guard the gate.'; prog = 1 - left / s.sw.length; } else if (stage === 1) { text = 'The gate is charging. Guard it'; prog = 1 - s.gt / (s.ko > 0 ? C.GATE_SEQ_KO : C.GATE_SEQ); } else { text = sealed ? 'The gate is sealed' : 'The gate is open. Stop them'; cls = sealed ? '' : 'open'; prog = 1; }
  } else if (me.st === 'downed') { text = 'You are down. Call for help'; cls = 'warn'; } else if (stage === 0) { text = left === s.sw.length ? `Repair ${left} switches` : `${left} switch${left === 1 ? '' : 'es'} left`; prog = 1 - left / s.sw.length; } else if (stage === 1) { text = s.ko > 0 ? 'The hunter is down. Get to the gate' : 'Get to the gate'; prog = 1 - s.gt / (s.ko > 0 ? C.GATE_SEQ_KO : C.GATE_SEQ); } else if (s.lk > 0) { text = 'The gate is sealed. Wait'; cls = 'warn'; } else { text = me.esc > 0 ? 'Stay in the light' : 'The gate is open. Reach the light'; cls = 'open'; prog = me.esc || 0; }
  const goal = $('goal'), bar = $('goalBar');
  setText(goal, text); if (goal.className !== cls) goal.className = cls; bar.classList.toggle('open', cls === 'open'); const bw = Math.round(Math.max(0, Math.min(1, prog)) * 100) + '%'; if (bar.firstElementChild.style.width !== bw) bar.firstElementChild.style.width = bw;
}
function hud(s, spectating) {
  const me = s.me, hunter = round.role === 'hunter';
  updateHud(s, round, roster);
  if (s.hs > 0) { const n = Math.ceil(s.hs); if (hud.n !== n) { hud.n = n; banner(hunter ? `You wake in ${n}` : `Move! The hunter wakes in ${n}`); sfx.click(); } } else if (hud.n) { hud.n = 0; banner(hunter ? 'Hunt.' : 'The hunter is loose', !hunter); sfx.stinger(); sfx.heart(0.8); }
  goalLine(s, me, hunter);

  const tag = $('sTag');
  if (s.dead) { tag.textContent = s.esc ? (s.spec ? `ESCAPED · watching ${roster[s.spec].name}` : 'ESCAPED') : s.spec ? `Watching ${roster[s.spec].name}` : 'Eliminated'; tag.style.color = s.esc ? '#fff1c2' : '#8d929c'; label('bAct', 'NEXT'); } else if (!hunter) {
    const [t, c] = me.st === 'downed' ? ['DOWN', '#ff6a5f'] : me.exp > 0 ? ['EXPOSED', '#ff6a5f'] : me.esc > 0 ? ['ESCAPING', '#fff1c2'] : me.con ? ['HIDDEN', '#d9d7d0'] : ['', ''];
    tag.textContent = t; tag.style.color = c;
    contextAct(s, me, false);
    label('bThrow', 'STONE', me.stn); $('bThrow').classList.toggle('cd', !me.stn || me.hid);
    $('bTrap').classList.toggle('show', !!me.cy && me.st === 'alive' && !me.hid); label('bTrap', 'TRAP', me.st2 > 0 ? Math.round(me.st2 * 100) + '%' : undefined);
    // the surge check
    const sk = me.sk ?? -1, sg = $('bSurge'), green = sk >= C.SURGE_GREEN0 && sk <= C.SURGE_GREEN1;
    sg.classList.toggle('show', sk >= 0); sg.classList.toggle('green', green);
    if (sk >= 0) { label('bSurge', green ? 'NOW!' : 'WAIT'); sg.style.background = `conic-gradient(rgba(255,241,194,${green ? 0.9 : 0.5}) ${Math.round((1 - sk / C.SURGE_END) * 360)}deg, rgba(20,18,10,.85) 0)`; if (green && !lastSurge) sfx.tick(); } else if (!sg.classList.contains('show')) sg.style.background = '';
    lastSurge = green;
  } else {
    tag.textContent = me.sn > 0 ? 'TRAPPED' : me.ko > 0 ? 'KNOCKED OUT' : me.li ? 'LISTENING' : !me.lt ? 'LIGHT OFF' : ''; tag.style.color = '#ffd166';
    contextAct(s, me, true);
    $('sAmmo').textContent = me.rl > 0 ? 'reloading…' : `${'▮'.repeat(me.am)}${'▯'.repeat(C.MAG - me.am)} +${me.rs}`;
    const locked = me.sc < 0;
    label('bSensor', locked ? 'SCENT' : 'SCENT', locked ? 'locked' : me.sc > 0 ? Math.ceil(me.sc) : undefined); $('bSensor').classList.toggle('cd', locked || me.sc > 0);
    $('bListen').classList.toggle('lit', !!me.li); $('bLight').classList.toggle('lit', !!me.lt);
    if (prev && prev.me.sc >= 0 && prev.me.sc < me.sc - 5) { hud.sens = performance.now(); sfx.sensor(); }
    if (prev && prev.thr !== s.thr && s.thr > 0) { sfx.perk(); banner(['', 'Faster', 'Quick reload · longer tracks', 'Scent pulse unlocked'][s.thr]); }
    if (!s.dead && s.hs <= 0) hint('hunt', 'Rings show sounds you hear. Walk toward them, and search lockers and bushes.');
  }
  const surv = !hunter && !s.dead;
  $('sStam').hidden = $('sNoise').hidden = !surv; $('sAmmo').hidden = !hunter;
  if (surv) { $('sStam').firstElementChild.style.width = me.stam + '%'; $('sStam').classList.toggle('lock', me.lock); $('sNoise').querySelector('i').style.width = Math.min(100, me.loud / 2.8) + '%'; }
  setMuffle(!spectating && me.st === 'downed');
}

// ---------- frame loop ----------
function tickInput() {
  const me = snap.me, spect = me.i !== myId || snap.dead;
  if (!spect) {
    if (ctl.mouse && round.role === 'hunter') { const [sx, sy] = view.screen(P.x, P.y); aim = Math.atan2(ctl.mouse.y - sy, ctl.mouse.x - sx); document.body.classList.add('mouse'); } else if (ctl.aiming) aim = Math.atan2(ctl.aimY, ctl.aimX);
    else if (Math.hypot(ctl.mx, ctl.my) > 0.15) {
      const want = Math.atan2(ctl.my, ctl.mx); let d = (want - aim) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      aim += round.role === 'hunter' ? Math.max(-0.2 * LAYOUT.sens, Math.min(0.2 * LAYOUT.sens, d)) : d * Math.min(1, 0.35 * LAYOUT.sens);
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
/** If frames take too long, drop the effects one tier for the rest of the session. */
function adapt(dt) {
  adapt.sum = (adapt.sum || 0) + dt; adapt.n = (adapt.n || 0) + 1;
  if (adapt.n < 90) return;
  const avg = adapt.sum / adapt.n; adapt.sum = adapt.n = 0;
  const cur = view.autoFx || prefs.fx;
  if (avg > 0.026 && cur !== 'off') { view.autoFx = cur === 'full' ? 'low' : 'off'; applyPrefs(); toast('Effects lowered for smoother play'); }
}
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - lastT) / 1000 || 0.016); lastT = t;
  if (curScreen !== 'game' || !snap || !P || !net || !view?.art) return;
  adapt(dt);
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
    ents.set(e.i, { ...e, x, y, a: o.a + d * u, alpha: Math.min(1, (was?.alpha || 0) + dt * 7), phase: (was?.phase || 0) + (mv < 30 ? mv * 0.22 : 0), walk: mv > 0.25, run: mv > 3.2, hunter: r.role === 'hunter', color: r.color, name: r.name });
  }
  for (const [id, e] of ents) if (!seen.has(id)) { e.alpha -= dt * 5; if (e.alpha <= 0) ents.delete(id); }

  // Heartbeat, only from what you can already see or hear.
  if (round.role !== 'hunter' && !snap.dead) {
    let near = 1e9; for (const e of ents.values()) if (e.hunter) near = Math.min(near, dist(e.x, e.y, mx, my));
    const fear = Math.max(near < 340 ? 1 - near / 340 : 0, pulse * 0.7);
    setTension(fear); if (fear > 0.55) hint('hide', 'The hunter is close. Stand still in a bush, or press HIDE beside a locker.');
    breathT -= dt; if (ctl.sprint && snap.me.stam < 50 && breathT <= 0) { sfx.breath(1 - snap.me.stam / 50); breathT = 1.5; }
    beatT -= dt; if (fear > 0.05 && beatT <= 0) { beatT = 1.1 - fear * 0.6; sfx.heart(0.25 + fear * 0.6); pulse = Math.max(pulse, fear); if (fear > 0.6) buzz(25); }
  }
  pulse = Math.max(0, pulse - dt * 0.8);
  const me = snap.me, sensorT = hud.sens ? C.SENSOR_TIME - (performance.now() - hud.sens) / 1000 : 0, hunter = round.role === 'hunter';
  // objectives the world draws, and the markers that point at them
  const sw = round.switches.map((q, i) => { const w = snap.sw[i] || [0, 0, 0]; return hunter ? { x: q.x, y: q.y, p: w[0] ? 1 : 0, done: !!w[0], n: 0, hot: w[1] ? 1 : 0 } : { x: q.x, y: q.y, p: w[0], done: !!w[1], n: w[2], hot: 0 }; });
  const crates = round.crates.map((q, i) => ({ x: q.x, y: q.y, taken: !!(snap.cr && snap.cr[i]) }));
  const marks = [];
  if (LAYOUT.hud.marks && !snap.dead) {
    if (!hunter) { if (snap.stg === 0) { sw.forEach((w, i) => { if (!w.done) marks.push({ x: w.x, y: w.y, col: '#ffc457', label: `SWITCH ${i + 1}` }); }); if (!me.cy) { const c = crates.filter((q) => !q.taken).sort((p, q) => dist(p.x, p.y, mx, my) - dist(q.x, q.y, mx, my))[0]; if (c) marks.push({ x: c.x, y: c.y, col: '#cfd2d6', label: 'TRAP' }); } } } else for (const f of flaresH) marks.push({ x: f.x, y: f.y, col: f.scent ? '#ff9a90' : '#ff7468', label: f.scent ? 'SCENT' : 'MACHINE' });
  }
  flaresH = flaresH.filter((f) => (f.t -= dt) > 0);
  if (snap.mt) for (const [id, x, y] of snap.mt) mm?.reveal(x, y, 6);
  const gate = round.exit, powered = snap.stg >= 1;
  mm?.draw({ x: mx, y: my, a: spect ? me.a : aim }, [
    ...sw.map((w) => ({ x: w.x, y: w.y, col: w.done ? '#ffffff' : '#ffc457', r: 3.2, ring: !w.done })),
    { x: gate.x, y: gate.y, col: snap.stg === 2 && snap.lk <= 0 ? '#fff1c2' : powered ? '#d8cfa0' : '#8a8d90', r: 5, ring: true },
    ...(hunter ? flaresH.map((f) => ({ x: f.x, y: f.y, col: '#ff7468', r: 5, ring: true })) : [...crates.filter((c) => !c.taken).map((c) => ({ x: c.x, y: c.y, col: '#cfd2d6', r: 2 })), ...(snap.tr || []).map(([x, y]) => ({ x, y, col: '#ff7468', r: 2 })), ...(snap.mt || []).map(([id, x, y]) => ({ x, y, col: pale(COLORS[roster[id].color]), r: 2.6 }))]),
    ...[...ents.values()].filter((e) => e.hunter !== hunter && !(e.f & 4)).map((e) => ({ x: e.x, y: e.y, col: e.hunter ? '#ff5046' : pale(COLORS[e.color]), r: 3 })),
  ]);
  view.draw({
    me: { ...me, x: mx, y: my, a: spect ? me.a : aim, role: P.role, color: P.color, phase: P.phase, walk: !spect && (P.moved || 0) > 0, run: !!P.sprinting && (P.moved || 0) > 0, sneak: !!ctl.sneak && !hunter }, ents: [...ents.values()],
    prints: snap.fp || [], blips: snap.bl || [], pings: snap.pg || [], flares: snap.fl || [], flash: snap.lf || 0, hideSpot, time: t / 1000, dt, names: roster, sensorT,
    exit: { x: gate.x, y: gate.y, open: snap.stg === 2 && snap.lk <= 0, t: snap.gt > 0 ? snap.gt : 0, sealed: snap.lk > 0 }, mission: { sw, crates, traps: snap.tr || [], role: P.role, time: t / 1000 }, marks, fx: view.autoFx || prefs.fx, reduced,
    pulse: me.st === 'downed' ? 0.8 : pulse,
  });
}

// ---------- start-up ----------
function setup() {
  $('name').value = store.get('name', '');
  $('cMap').innerHTML = '<option value="random">Random</option>' + MAPS.map((m) => `<option value="${m.id}">${m.name}</option>`).join('');
  loadLayout(); initButtons(); applyLayout('survivor');
  const click = (id, f) => $(id).addEventListener('click', () => { unlock(); sfx.click(); f(); });
  click('bPractice', () => { fullscreen(); startPractice(); }); click('bHost', () => { fullscreen(); hostGame(); }); click('bJoin', () => joinForm('join')); click('bBack', () => joinForm(null)); click('bGo', () => { fullscreen(); submitJoin(); });
  click('bHow', () => setOver('how', true)); click('bHowOk', () => setOver('how', false));
  click('bLeave', quit); click('bBotAdd', () => net?.send({ t: 'addBot' })); click('bBotDel', () => net?.send({ t: 'removeBot' }));
  click('bReady', () => { const me = room.players.find((p) => p.id === myId); net?.send(room.host === myId ? { t: 'start' } : { t: 'ready', v: !me.ready }); });
  $('cMap').addEventListener('change', (e) => net?.send({ t: 'config', map: e.target.value }));
  $('cRounds').addEventListener('change', (e) => net?.send({ t: 'config', rounds: +e.target.value }));
  $('cSide').addEventListener('change', (e) => { store.set('side', e.target.value); net?.send({ t: 'config', side: e.target.value }); });
  $('hDiff').innerHTML = DIFF_IDS.map((id) => `<option value="${id}">${DIFFS[id].name}</option>`).join(''); $('hDiff').value = store.get('diff', 'normal'); $('hSide').value = store.get('side', 'random');
  $('hDiff').addEventListener('change', (e) => store.set('diff', e.target.value)); $('hSide').addEventListener('change', (e) => store.set('side', e.target.value));
  const lay = () => { const o = topOver(); if (o && o !== 'layout') setOver(o, false); openEditor(round?.role || 'survivor', () => { applyLayout(round?.role || 'survivor'); if (curScreen === 'game' && round) setOver('pause', true); }); };
  for (const id of ['bLayout0', 'pLayout', 'sLayout']) click(id, lay);
  for (const id of ['code', 'addr']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') submitJoin(); });
  applyPrefs();
  click('bMute', () => { prefs.mute = !prefs.mute; savePrefs(); });
  click('bMenu', () => setOver('pause', true));
  click('pResume', () => setOver('pause', false)); click('pSettings', () => setOver('settings', true)); click('pHow', () => setOver('how', true));
  let armed = 0; click('pLeave', () => { if (performance.now() - armed < 3000) { setOver('pause', false); quit(); } else { armed = performance.now(); $('pLeave').textContent = 'Tap again to leave'; setTimeout(() => { if (!$('pause').hidden) $('pLeave').textContent = 'Leave match'; }, 3000); } });
  click('bSettings', () => setOver('settings', true)); click('bSettings2', () => setOver('settings', true)); click('sDone', () => setOver('settings', false));
  $('sSound').addEventListener('click', () => { prefs.mute = !prefs.mute; savePrefs(); unlock(); sfx.click(); });
  $('sVol').addEventListener('input', (e) => { prefs.vol = +e.target.value; savePrefs(); unlock(); });
  $('sVol').addEventListener('change', () => sfx.step('wood', 0.2));
  $('sFx').addEventListener('change', (e) => { prefs.fx = e.target.value; savePrefs(); });
  $('sHaptic').addEventListener('click', () => { prefs.haptic = !prefs.haptic; savePrefs(); if (prefs.haptic) buzz(40); });
  $('hint').addEventListener('click', () => { $('hint').hidden = true; });
  for (const id of ['lCode', 'lAddr']) { const el = $(id); const go = () => { const t = el.textContent.split('\n')[0].trim(); if (t) copy(t); }; el.addEventListener('click', go); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(); }); }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && curScreen === 'game' && e.target.tagName !== 'INPUT') { const o = topOver(); if (o) setOver(o, false); else setOver('pause', true); } });
  initInput(() => round?.role, () => curScreen === 'game' && !!snap);
  // The phone's back button, called by the Android app. Returns true if handled.
  window.__nhBack = () => { if (editing()) { $('lyCancel').click(); return true; } const o = topOver(); if (o) { setOver(o, false); return true; } if (curScreen === 'game') { setOver('pause', true); return true; } if (curScreen === 'lobby') { quit(); return true; } if (joinForm.mode) { joinForm(null); return true; } return false; };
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
