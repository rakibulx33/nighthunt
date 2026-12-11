import { LAYOUT } from './layout.js';

// Touch sticks and buttons, plus keyboard and mouse. main.js reads `ctl` 30 times a second.
export const ctl = { mx: 0, my: 0, aimX: 0, aimY: 0, aiming: false, sprint: false, sneak: false, act: false, mouse: null, events: [] };
const $ = (id) => document.getElementById(id);
export const fireEvent = (e) => { if (ctl.events.length < 6) ctl.events.push(e); };
let haptics = true;
export const setHaptics = (on) => { haptics = on; };
const buzz = (ms) => { if (haptics) { try { navigator.vibrate?.(ms); } catch { /* not supported */ } } };
export { buzz };

const wheel = (on) => { $('wheel').hidden = !on; };
export function reset() {
  wheel(false);
  Object.assign(ctl, { mx: 0, my: 0, aimX: 0, aimY: 0, aiming: false, sprint: false, sneak: false, act: false, mouse: null, events: [] });
  keys.clear();
  for (const b of document.querySelectorAll('.btn.on')) b.classList.remove('on');
  for (const s of sticks) s.end();
}

const sticks = [];
function stick(zoneId, baseId, set, canFix) {
  const zone = $(zoneId), base = $(baseId), knob = base.firstElementChild;
  let id = null, ox = 0, oy = 0, R = 52;
  const fixed = () => canFix && LAYOUT.stick === 'fixed';
  const end = () => { id = null; base.classList.remove('live'); knob.style.transform = ''; if (!fixed()) base.style.left = base.style.top = ''; set(0, 0, false); };
  const drive = (e) => {
    let dx = e.clientX - ox, dy = e.clientY - oy; const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    if (d < 9) set(0, 0, false); else { const m = Math.min(1, d / R); set((dx / Math.min(d, R)) * m, (dy / Math.min(d, R)) * m, true); }
  };
  zone.addEventListener('pointerdown', (e) => {
    if (id !== null || e.pointerType === 'mouse') return;
    id = e.pointerId; R = 52 * (canFix ? LAYOUT.stickSize : 1);
    if (fixed()) { const b = base.getBoundingClientRect(); ox = b.left + b.width / 2; oy = b.top + b.height / 2; } else {
      ox = e.clientX; oy = e.clientY;
      const z = zone.getBoundingClientRect();
      base.style.left = ox - z.left + 'px'; base.style.top = oy - z.top + 'px';
    }
    base.classList.add('live');
    try { zone.setPointerCapture(id); } catch { /* pointer already gone */ }
    e.preventDefault(); if (fixed()) drive(e);
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    drive(e);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(ev, (e) => { if (e.pointerId === id) end(); });
  sticks.push({ end });
}

function hold(id, on, off) {
  const b = $(id);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { b.setPointerCapture(e.pointerId); } catch { /* gone */ } b.classList.add('on'); buzz(8); on(); });
  const up = () => { if (b.classList.contains('on')) { b.classList.remove('on'); off?.(); } };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
}

const keys = new Set();
function keyMove() {
  const k = (...a) => a.some((x) => keys.has(x));
  ctl.mx = (k('d', 'arrowright') ? 1 : 0) - (k('a', 'arrowleft') ? 1 : 0);
  ctl.my = (k('s', 'arrowdown') ? 1 : 0) - (k('w', 'arrowup') ? 1 : 0);
}

export function init(getRole, active) {
  stick('zoneL', 'stickL', (x, y) => { ctl.mx = x; ctl.my = y; }, true);
  stick('zoneR', 'stickR', (x, y, live) => { ctl.aiming = live; if (live) { ctl.aimX = x; ctl.aimY = y; ctl.mouse = null; } });
  hold('bAct', () => { ctl.act = true; fireEvent('action'); }, () => { ctl.act = false; });
  hold('bSprint', () => { ctl.sprint = true; ctl.sneak = false; $('bSneak').classList.remove('lit'); }, () => { ctl.sprint = false; });
  hold('bSneak', () => { ctl.sneak = !ctl.sneak; $('bSneak').classList.toggle('lit', ctl.sneak); });
  hold('bThrow', () => fireEvent('throw')); hold('bTrap', () => fireEvent('trap')); hold('bSurge', () => fireEvent('skill'));
  hold('bComms', () => wheel(true));
  for (const b of $('wheel').querySelectorAll('button')) b.addEventListener('click', () => { fireEvent('comm:' + b.dataset.k); wheel(false); buzz(10); });
  hold('bFire', () => fireEvent('fire')); hold('bReload', () => fireEvent('reload')); hold('bSensor', () => fireEvent('sensor'));
  hold('bLight', () => fireEvent('light')); hold('bListen', () => fireEvent('listen'));

  addEventListener('keydown', (e) => {
    if (!active() || e.repeat || e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase(), hunter = getRole() === 'hunter';
    document.body.classList.add('kb');
    if (!$('wheel').hidden && '1234'.includes(k) && k) { fireEvent('comm:' + (+k - 1)); wheel(false); return; }
    keys.add(k); keyMove();
    if (k === 'e') { ctl.act = true; fireEvent('action'); }
    if (k === 'shift') ctl.sprint = true;
    if (k === 'c') { ctl.sneak = !ctl.sneak; $('bSneak').classList.toggle('lit', ctl.sneak); }
    if (hunter) { if (k === ' ') fireEvent('fire'); if (k === 'r') fireEvent('reload'); if (k === 'q') fireEvent('sensor'); if (k === 'f') fireEvent('light'); if (k === 'x') fireEvent('listen'); } else { if (k === 'g') fireEvent('throw'); if (k === 't') fireEvent('trap'); if (k === ' ') fireEvent('skill'); if (k === 'q') wheel($('wheel').hidden); }
    if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
  });
  addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); keys.delete(k); if (!active()) return; keyMove(); if (k === 'e') ctl.act = false; if (k === 'shift') ctl.sprint = false; });
  const g = $('game');
  g.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') ctl.mouse = { x: e.clientX, y: e.clientY }; });
  g.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && !e.target.closest('button') && getRole() === 'hunter') fireEvent('fire'); });
  g.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('blur', () => { keys.clear(); ctl.act = ctl.sprint = false; });
}
