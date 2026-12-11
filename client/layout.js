import { icon } from './icons.js';

// Everything about where controls sit and which HUD parts show: loaded once, edited on a live preview, saved per phone.
const $ = (id) => document.getElementById(id);
const KEY = 'nh.layout.v2';

/** Button ids per role, with the icon and label the editor shows. */
export const BUTTONS = {
  survivor: [['bAct', 'hide', 'ACTION'], ['bSprint', 'run', 'RUN'], ['bSneak', 'sneak', 'SNEAK'], ['bThrow', 'stone', 'STONE'], ['bTrap', 'trap', 'TRAP'], ['bComms', 'comms', 'COMMS'], ['bSurge', 'bolt', 'SURGE']],
  hunter: [['bAct', 'eye', 'ACTION'], ['bFire', 'fire', 'FIRE'], ['bReload', 'reload', 'RELOAD'], ['bSensor', 'sensor', 'SCENT'], ['bLight', 'light', 'LIGHT'], ['bListen', 'listen', 'LISTEN']],
};
// Centre of each button as a fraction of the screen, plus a size multiplier.
const DEFAULTS = {
  survivor: { bAct: [0.81, 0.8, 1.08], bSprint: [0.93, 0.8, 1], bSneak: [0.93, 0.56, 0.9], bThrow: [0.81, 0.56, 0.9], bTrap: [0.69, 0.8, 0.9], bComms: [0.69, 0.56, 0.8], bSurge: [0.5, 0.6, 1.5] },
  hunter: { bAct: [0.8, 0.8, 1], bFire: [0.93, 0.78, 1.15], bReload: [0.93, 0.52, 0.8], bSensor: [0.8, 0.54, 0.8], bLight: [0.68, 0.8, 0.8], bListen: [0.68, 0.56, 0.8] },
};
const STICK = [0.14, 0.72]; // fixed move-stick centre
export const HUD_PARTS = [['map', 'Minimap'], ['mission', 'Mission tracker'], ['team', 'Team list'], ['feed', 'Event feed'], ['noise', 'Noise meter'], ['marks', 'Objective markers']];

const base = () => ({ v: 2, size: 1, opacity: 0.8, lefty: false, stick: 'floating', stickSize: 1, sens: 1, hudScale: 1, hud: Object.fromEntries(HUD_PARTS.map(([k]) => [k, true])), pos: { survivor: {}, hunter: {} }, stickPos: STICK.slice() });
export const LAYOUT = base();

export function loadLayout() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.v === 2) { const b = base(); Object.assign(LAYOUT, b, s, { hud: { ...b.hud, ...s.hud }, pos: { survivor: { ...s.pos?.survivor }, hunter: { ...s.pos?.hunter } } }); }
  } catch { /* corrupt or private mode: keep defaults */ }
}
export function saveLayout() { try { localStorage.setItem(KEY, JSON.stringify(LAYOUT)); } catch { /* private mode */ } }
export function resetLayout() { Object.assign(LAYOUT, base()); saveLayout(); }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mirrored = () => LAYOUT.lefty;
/** Positions are stored as for a right-handed player and mirrored for a left-handed one. */
export function posOf(role, id) { const d = DEFAULTS[role][id] || [0.5, 0.5, 1], p = LAYOUT.pos[role][id] || d; return [mirrored() ? 1 - p[0] : p[0], p[1], p[2] ?? d[2]]; }
export function stickCentre() { const [x, y] = LAYOUT.stickPos; return [mirrored() ? 1 - x : x, y]; }

/** Puts every control where the player wants it. */
export function applyLayout(role) {
  const root = document.body, r = role === 'hunter' ? 'hunter' : 'survivor';
  root.classList.toggle('lefty', LAYOUT.lefty); root.classList.toggle('stick-fixed', LAYOUT.stick === 'fixed');
  for (const [k] of HUD_PARTS) root.classList.toggle('h-no' + k, !LAYOUT.hud[k]);
  const st = $('btns').style; st.setProperty('--bo', String(LAYOUT.opacity));
  const hs = String(LAYOUT.hudScale); for (const id of ['hLeft', 'hCenter', 'hRight']) $(id).style.setProperty('--hs', hs);
  for (const [id] of BUTTONS[r]) {
    const el = $(id); if (!el) continue;
    const [x, y, s] = posOf(r, id);
    el.style.left = (x * 100).toFixed(2) + '%'; el.style.top = (y * 100).toFixed(2) + '%'; el.style.setProperty('--bs', (s * LAYOUT.size).toFixed(3));
  }
  const [sx, sy] = stickCentre(), b = $('stickL');
  b.style.setProperty('--ss', String(LAYOUT.stickSize));
  if (LAYOUT.stick === 'fixed') { b.style.left = (sx * 100).toFixed(2) + '%'; b.style.top = (sy * 100).toFixed(2) + '%'; } else { b.style.left = b.style.top = ''; }
}

// ---------- the editor ----------
let ed = null;
export function openEditor(role, onClose) {
  const r = role === 'hunter' ? 'hunter' : 'survivor', wrap = $('layout');
  ed = { role: r, onClose, snapshot: JSON.stringify(LAYOUT) };
  wrap.hidden = false; build(); document.body.classList.add('editing');
}
function close(keep) {
  if (!ed) return;
  if (!keep) { const prev = JSON.parse(ed.snapshot); for (const k of Object.keys(LAYOUT)) delete LAYOUT[k]; Object.assign(LAYOUT, prev); } else saveLayout();
  const cb = ed.onClose; ed = null; $('layout').hidden = true; document.body.classList.remove('editing'); cb?.();
}
function build() {
  const w = $('layout'), ar = (innerWidth / innerHeight).toFixed(3);
  w.innerHTML = `
  <div class="lyPanel">
    <div class="lyHead"><h3>Controls</h3>
      <div class="seg" id="lyRole"><button data-r="survivor">Survivor</button><button data-r="hunter">Hunter</button></div></div>
    <label>Button size <output id="oSize"></output><input type="range" id="lySize" min="0.7" max="1.5" step="0.05"></label>
    <label>Button opacity <output id="oOp"></output><input type="range" id="lyOp" min="0.3" max="1" step="0.05"></label>
    <label>Stick size <output id="oSs"></output><input type="range" id="lySs" min="0.7" max="1.6" step="0.05"></label>
    <label>Aim speed <output id="oSens"></output><input type="range" id="lySens" min="0.5" max="2" step="0.1"></label>
    <label>HUD size <output id="oHs"></output><input type="range" id="lyHs" min="0.7" max="1.3" step="0.05"></label>
    <label id="lyOneRow">Selected button <output id="oOne"></output><input type="range" id="lyOne" min="0.5" max="2" step="0.05"></label>
    <div class="setrow"><span>Left-handed</span><button class="toggle" id="lyLeft"></button></div>
    <div class="setrow"><span>Move stick</span><button class="toggle" id="lyStick"></button></div>
    <h4>Show on screen</h4>
    <div class="chips" id="lyHud">${HUD_PARTS.map(([k, n]) => `<button class="chip" data-k="${k}">${n}</button>`).join('')}</div>
    <h4>Presets</h4>
    <div class="chips"><button class="chip" data-p="standard">Standard</button><button class="chip" data-p="lefty">Left-handed</button><button class="chip" data-p="compact">Compact</button><button class="chip" data-p="large">Large</button></div>
    <div class="row"><button id="lyReset">Reset</button><button id="lyCancel">Cancel</button><button class="red" id="lyDone">Save</button></div>
  </div>
  <div class="lyStageWrap"><div class="lyStage" id="lyStage" style="aspect-ratio:${ar}"><div class="lyHint">Drag a button to move it. Tap one, then use “Selected button” to resize it.</div></div></div>`;
  for (const b of w.querySelectorAll('#lyRole button')) b.addEventListener('click', () => { ed.role = b.dataset.r; paint(); });
  const bind = (id, key, out, fmt) => { const el = $(id); el.addEventListener('input', () => { LAYOUT[key] = +el.value; $(out).textContent = fmt(+el.value); paint(true); }); };
  bind('lySize', 'size', 'oSize', (v) => Math.round(v * 100) + '%'); bind('lyOp', 'opacity', 'oOp', (v) => Math.round(v * 100) + '%'); bind('lySs', 'stickSize', 'oSs', (v) => Math.round(v * 100) + '%');
  bind('lySens', 'sens', 'oSens', (v) => v.toFixed(1) + '×'); bind('lyHs', 'hudScale', 'oHs', (v) => Math.round(v * 100) + '%');
  $('lyOne').addEventListener('input', () => { if (!ed.sel) return; const cur = posOf(ed.role, ed.sel), raw = LAYOUT.pos[ed.role][ed.sel] || DEFAULTS[ed.role][ed.sel]; LAYOUT.pos[ed.role][ed.sel] = [raw[0], raw[1], +$('lyOne').value]; void cur; drawStage(); paint(true); });
  $('lyLeft').addEventListener('click', () => { LAYOUT.lefty = !LAYOUT.lefty; paint(); });
  $('lyStick').addEventListener('click', () => { LAYOUT.stick = LAYOUT.stick === 'fixed' ? 'floating' : 'fixed'; paint(); });
  for (const b of w.querySelectorAll('#lyHud .chip')) b.addEventListener('click', () => { LAYOUT.hud[b.dataset.k] = !LAYOUT.hud[b.dataset.k]; paint(); });
  for (const b of w.querySelectorAll('[data-p]')) b.addEventListener('click', () => preset(b.dataset.p));
  $('lyReset').addEventListener('click', () => { const keep = ed; resetLayout(); ed = keep; paint(); });
  $('lyCancel').addEventListener('click', () => close(false)); $('lyDone').addEventListener('click', () => close(true));
  paint();
}
function preset(p) {
  const b = base();
  Object.assign(LAYOUT, { ...b, hud: LAYOUT.hud, sens: LAYOUT.sens });
  if (p === 'lefty') LAYOUT.lefty = true;
  if (p === 'compact') { LAYOUT.size = 0.82; LAYOUT.opacity = 0.65; LAYOUT.stickSize = 0.85; }
  if (p === 'large') { LAYOUT.size = 1.3; LAYOUT.stickSize = 1.3; }
  paint();
}
function paint(sliderOnly) {
  const r = ed.role, w = $('layout');
  for (const b of w.querySelectorAll('#lyRole button')) b.classList.toggle('on', b.dataset.r === r);
  const set = (id, v, f) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
  set('lySize', LAYOUT.size); set('lyOp', LAYOUT.opacity); set('lySs', LAYOUT.stickSize); set('lySens', LAYOUT.sens); set('lyHs', LAYOUT.hudScale);
  $('oSize').textContent = Math.round(LAYOUT.size * 100) + '%'; $('oOp').textContent = Math.round(LAYOUT.opacity * 100) + '%'; $('oSs').textContent = Math.round(LAYOUT.stickSize * 100) + '%'; $('oSens').textContent = LAYOUT.sens.toFixed(1) + '×'; $('oHs').textContent = Math.round(LAYOUT.hudScale * 100) + '%';
  $('lyLeft').textContent = LAYOUT.lefty ? 'On' : 'Off'; $('lyStick').textContent = LAYOUT.stick === 'fixed' ? 'Fixed' : 'Floating';
  for (const b of w.querySelectorAll('#lyHud .chip')) b.classList.toggle('on', !!LAYOUT.hud[b.dataset.k]);
  void sliderOnly;
  const one = ed.sel && BUTTONS[r].some(([id]) => id === ed.sel); $('lyOneRow').classList.toggle('dim', !one);
  if (one) { $('lyOne').value = posOf(r, ed.sel)[2]; $('oOne').textContent = (ed.sel && BUTTONS[r].find(([id]) => id === ed.sel)[2]) || ''; } else $('oOne').textContent = 'tap a button';
  drawStage();
}
function drawStage() {
  const st = $('lyStage'), r = ed.role, k = st.clientWidth / innerWidth || 0.5;
  for (const e of st.querySelectorAll('.ghost')) e.remove();
  const mk = (id, ic, label, x, y, s, extra = '') => {
    const e = document.createElement('div'); e.className = 'ghost btn' + extra + (ed.sel === id ? ' sel' : ''); e.dataset.id = id;
    e.innerHTML = `${icon(ic)}<span class="l">${label}</span>`;
    e.style.left = x * 100 + '%'; e.style.top = y * 100 + '%'; e.style.setProperty('--bs', (s * k).toFixed(3)); e.style.opacity = String(Math.max(0.45, LAYOUT.opacity));
    st.append(e); return e;
  };
  // HUD blocks as outlines
  const block = (cls, label, on) => { const e = document.createElement('div'); e.className = 'ghost blk ' + cls + (on ? '' : ' off'); e.textContent = label; e.style.setProperty('--hs', LAYOUT.hudScale); st.append(e); };
  block('bMission', 'Mission', LAYOUT.hud.mission); block('bTeam', 'Team', LAYOUT.hud.team); block('bMap', 'Map', LAYOUT.hud.map);
  const [sx, sy] = stickCentre();
  const stick = document.createElement('div'); stick.className = 'ghost gstick' + (LAYOUT.stick === 'fixed' ? '' : ' off'); stick.dataset.id = '__stick'; stick.style.left = sx * 100 + '%'; stick.style.top = sy * 100 + '%'; stick.style.setProperty('--ss', (LAYOUT.stickSize * k).toFixed(3)); stick.innerHTML = '<i></i><span>MOVE</span>'; st.append(stick);
  if (LAYOUT.stick === 'fixed') drag(stick, null);
  for (const [id, ic, label] of BUTTONS[r]) { const [x, y, s] = posOf(r, id); drag(mk(id, ic, label, x, y, s), r); }
}
function drag(el, role) {
  let on = false, dx = 0, dy = 0;
  el.addEventListener('pointerdown', (e) => { on = true; el.setPointerCapture(e.pointerId); const b = el.getBoundingClientRect(); dx = e.clientX - (b.left + b.width / 2); dy = e.clientY - (b.top + b.height / 2); el.classList.add('drag'); e.preventDefault(); if (role) { ed.sel = el.dataset.id; for (const g of $('lyStage').querySelectorAll('.ghost.btn')) g.classList.toggle('sel', g === el); const one = $('lyOne'); one.value = posOf(role, ed.sel)[2]; $('lyOneRow').classList.remove('dim'); $('oOne').textContent = el.querySelector('.l').textContent; } });
  el.addEventListener('pointermove', (e) => {
    if (!on) return; const st = $('lyStage').getBoundingClientRect();
    const x = clamp((e.clientX - dx - st.left) / st.width, 0.04, 0.96), y = clamp((e.clientY - dy - st.top) / st.height, 0.08, 0.95);
    el.style.left = x * 100 + '%'; el.style.top = y * 100 + '%';
    const id = el.dataset.id;
    if (id === '__stick') LAYOUT.stickPos = [mirrored() ? 1 - x : x, y]; else { const cur = posOf(role, id); LAYOUT.pos[role][id] = [mirrored() ? 1 - x : x, y, cur[2]]; }
  });
  const up = () => { on = false; el.classList.remove('drag'); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => { if (!role) return; e.preventDefault(); const id = el.dataset.id, cur = posOf(role, id); LAYOUT.pos[role][id] = [cur[0], cur[1], clamp(cur[2] * (e.deltaY < 0 ? 1.08 : 0.92), 0.5, 2)]; drawStage(); }, { passive: false });
}
export const editing = () => !!ed;
