import { COLORS } from '../shared/constants.js';
import { pale } from './art.js';
import { icon } from './icons.js';

// The mission tracker, team cards and the one-line goal. Built once per round, then only changed values are written.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const set = (el, key, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; } };
const text = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const THREAT = ['The hunter is calm', 'Faster', 'Quick reload · longer tracks', 'Scent pulse unlocked'];

export function buildHud(round, roster) {
  const hunter = round.role === 'hunter';
  const surv = round.players.filter((p) => p.role === 'survivor');
  $('team').innerHTML = surv.map((p) => `<div class="tc" data-i="${roster[p.id].i}"><i style="background:${pale(COLORS[p.color])}"></i><span>${esc(p.name)}${p.id === round.you ? ' (you)' : ''}</span><em></em></div>`).join('');
  $('mSw').innerHTML = Array.from({ length: round.diff.switches }, (_, i) => `<div class="sw" data-i="${i}"><b>${i + 1}</b><div class="bar"><i></i></div><em></em></div>`).join('');
  $('mTitle').textContent = hunter ? 'Your hunt' : 'Team mission';
  $('mission').classList.toggle('hunter', hunter);
  for (const k of ['mStage', 'mCount', 'mTrap', 'mHunt', 'mThreat']) { const e = $(k); if (e) { e._h = undefined; } }
  $('mTrap').hidden = hunter; $('mHunt').hidden = !hunter;
}

/** Updates every tracker from one snapshot. Returns nothing; the DOM is the output. */
export function updateHud(s, round, roster) {
  const hunter = round.role === 'hunter', me = s.me, need = round.need;
  const stage = s.stg ?? 0, sealed = s.lk > 0;
  const done = s.sw.filter((w) => (hunter ? w[0] : w[1])).length, total = s.sw.length;
  // stage line
  let title, count = '';
  if (s.dead && !hunter) { title = s.esc ? 'You got out' : 'You were taken'; count = `${s.ec}/${need} out`; } else if (stage === 0) { title = hunter ? 'Keep the lights off' : 'Restore the power'; count = `${done}/${total}`; } else if (stage === 1) { title = hunter ? 'The gate is charging' : 'The gate is charging'; count = fmt(Math.ceil(s.gt)); } else if (sealed) { title = hunter ? 'Gate sealed' : 'The gate is sealed'; count = fmt(Math.ceil(s.lk)); } else { title = hunter ? 'Stop them escaping' : 'Get out through the gate'; count = `${s.ec}/${need} out`; }
  text($('mStage'), title); text($('mCount'), count);
  $('mission').dataset.stage = String(sealed ? 3 : stage);

  const rows = $('mSw').children;
  for (let i = 0; i < rows.length; i++) {
    const w = s.sw[i], r = rows[i]; if (!w) continue;
    const fin = hunter ? w[0] : w[1], p = hunter ? (fin ? 1 : 0) : w[0], cls = fin ? 'done' : (hunter ? w[1] : w[2] > 0) ? 'live' : '';
    if (r.className !== 'sw ' + cls) r.className = 'sw ' + cls;
    const bar = r.firstElementChild.nextElementSibling.firstElementChild, wd = Math.round(p * 100) + '%';
    if (bar.style.width !== wd) bar.style.width = wd;
    const em = r.lastElementChild, t = fin ? '✓' : hunter ? (w[1] ? 'working' : '') : w[2] > 1 ? `×${w[2]}` : '';
    if (em.textContent !== t) em.textContent = t;
  }

  if (!hunter) {
    const [sn, of] = s.sn || [0, 3];
    let h = `<div class="mrow"><span>${icon('trap')} Snare the hunter</span><b>${'●'.repeat(sn)}${'○'.repeat(Math.max(0, of - sn))}</b></div>`;
    if (s.ko > 0 || (me && me.ko > 0)) h = `<div class="mrow hot"><span>${icon('bolt')} Hunter knocked out</span><b>go!</b></div>`;
    else if (s.bo > 0) h = `<div class="mrow hot"><span>${icon('run')} Speed boost</span><b>${Math.ceil(s.bo)}s</b></div>`;
    else if (s.en > 0) h = `<div class="mrow warn"><span>${icon('warn')} Hunter enraged</span><b>${Math.ceil(s.en)}s</b></div>`;
    if (me && me.cy && !s.dead) h += `<div class="mrow hot"><span>${icon('crate')} Carrying a trap</span><b>set it</b></div>`;
    set($('mTrap'), 'h', h);
  } else {
    const [kills, downs, corr] = s.mc || [0, 0, 0];
    const dn = s.sw.filter((w) => w[0]).length;
    const row = (ic, label, val, ok) => `<div class="mrow ${ok ? 'ok' : ''}"><span>${icon(ic)} ${label}</span><b>${val}</b></div>`;
    set($('mHunt'), 'h', row('bolt', 'Cut the power', `${corr} cut · ${dn}/${total} on`, corr >= 2) + row('skull', 'Take them down', `${downs} down · ${kills} out`, kills >= 1) + row('lock', 'Seal the gate', s.lu > 0 ? `${s.lu} left` : 'none left', false));
  }
  // threat meter
  const thr = s.thr || 0, tm = $('mThreat');
  set(tm, 'h', `<div class="thr">${[1, 2, 3].map((i) => `<i class="${thr >= i ? 'on' : ''}"></i>`).join('')}</div><span>${hunter ? 'Your edge' : 'The hunter'}: ${THREAT[thr]}</span>`);

  // team cards
  for (const c of $('team').children) {
    const st = s.st[+c.dataset.i], em = c.lastElementChild, cls = st === 1 ? 'dn' : st === 2 ? 'xx' : st === 3 ? 'ee' : '', t = st === 1 ? 'down' : st === 2 ? 'lost' : st === 3 ? 'out' : '';
    if (c.className !== 'tc ' + cls) c.className = 'tc ' + cls;
    if (em.textContent !== t) em.textContent = t;
  }
  text($('hTimer'), fmt(Math.ceil(s.tm))); $('hTimer').classList.toggle('low', s.tm < 20);
}
