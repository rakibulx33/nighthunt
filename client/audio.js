// Every sound is synthesised, so the game ships no audio files.
// The mood is Limbo's: near silence, a cavernous reverb on everything, and sparse, unsettling events.
let ac = null, bus = null, lp = null, out = null, wetIn = null, noiseBuf = null, amb = null, muted = false, volume = 0.8, muffled = false;

const level = () => (muted ? 0 : volume);

export function unlock() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  const comp = ac.createDynamicsCompressor();
  out = ac.createGain(); out.gain.value = level(); out.connect(comp); comp.connect(ac.destination);
  lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.connect(out);
  bus = ac.createGain(); bus.connect(lp);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // One shared hall: everything sends a little into it.
  wetIn = ac.createGain();
  const verb = ac.createConvolver(); verb.buffer = impulse(3.2);
  const wetOut = ac.createGain(); wetOut.gain.value = 0.9;
  wetIn.connect(verb); verb.connect(wetOut); wetOut.connect(bus);
}
function impulse(sec) {
  const n = Math.floor(ac.sampleRate * sec), buf = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c); let y = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n, k = 0.5 - t * 0.44; // the tail gets darker as it fades
      y += ((Math.random() * 2 - 1) - y) * k;
      d[i] = y * Math.pow(1 - t, 2.6) * 1.8;
    }
  }
  return buf;
}
export function setMuted(m) { muted = m; if (out) out.gain.setTargetAtTime(level(), ac.currentTime, 0.05); }
export function setVolume(v) { volume = Math.max(0, Math.min(1, v)); if (out) out.gain.setTargetAtTime(level(), ac.currentTime, 0.05); }
/** Underwater muffle, used while downed. */
export function setMuffle(on) { if (on === muffled) return; muffled = on; if (lp) lp.frequency.setTargetAtTime(on ? 650 : 20000, ac.currentTime, 0.25); }

function chain(gain, pan, wet = 0.25) {
  const g = ac.createGain(); g.gain.value = gain;
  let end = g;
  if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0)); g.connect(p); end = p; }
  end.connect(bus);
  if (wet > 0) { const w = ac.createGain(); w.gain.value = wet; end.connect(w); w.connect(wetIn); }
  return g;
}
function burst({ dur = 0.1, f = 800, q = 1, type = 'bandpass', gain = 0.3, pan = 0, at = 0, f2, atk = 0.006, wet }) {
  if (!ac) return;
  const t = ac.currentTime + at, s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = chain(1, pan, wet);
  s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
function tone({ dur = 0.2, f = 200, f2, type = 'sine', gain = 0.2, pan = 0, at = 0, atk = 0.012, wet, cut }) {
  if (!ac) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = chain(1, pan, wet);
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (cut) { const l = ac.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; o.connect(l); node = l; }
  node.connect(g); o.start(t); o.stop(t + dur + 0.02);
}

const SURF = { grass: [420, 0.6], dirt: [340, 0.7], wood: [200, 2], concrete: [760, 1], metal: [1500, 5] };
export const sfx = {
  step(surface, v = 0.1, pan = 0) { const [f, q] = SURF[surface] || SURF.wood; burst({ dur: 0.09, f: f * (0.9 + Math.random() * 0.2), q, gain: v, pan, wet: 0.4 }); },
  noise(kind, v, pan) {
    const g = 0.08 + v * 0.4;
    switch (kind) {
      case 'step': return burst({ dur: 0.11, f: 200, q: 1.4, gain: g, pan, wet: 0.5 });
      case 'run': return burst({ dur: 0.09, f: 340, q: 1, gain: g, pan, wet: 0.4 });
      case 'rustle': burst({ dur: 0.25, f: 2400, q: 0.8, gain: g * 0.6, pan, atk: 0.04 }); return burst({ dur: 0.18, f: 3200, q: 1, gain: g * 0.35, pan, at: 0.09, atk: 0.04 });
      case 'door': tone({ dur: 0.7, f: 90, f2: 140, type: 'sawtooth', gain: g * 0.22, pan, cut: 420, wet: 0.5 }); return burst({ dur: 0.5, f: 700, f2: 300, q: 4, gain: g * 0.25, pan, atk: 0.1, wet: 0.5 });
      case 'stone': burst({ dur: 0.06, f: 1800, q: 4, gain: g, pan, wet: 0.6 }); return burst({ dur: 0.05, f: 1500, q: 4, gain: g * 0.6, pan, at: 0.13, wet: 0.6 });
      case 'glass': burst({ dur: 0.3, f: 5000, type: 'highpass', gain: g * 0.55, pan, wet: 0.6 }); return tone({ dur: 0.2, f: 3100, gain: g * 0.1, pan, wet: 0.6 });
      case 'shot': return sfx.shot(v, pan);
      case 'hide': return tone({ dur: 0.45, f: 120, f2: 70, type: 'sawtooth', gain: g * 0.2, pan, cut: 300, wet: 0.5 });
      case 'search': return burst({ dur: 0.3, f: 600, q: 0.8, gain: g * 0.6, pan, atk: 0.05 });
      case 'gate': return sfx.gate(v, pan);
      case 'machine': return sfx.machine(v, pan);
      case 'bang': return sfx.bang(v, pan);
      case 'spark': return sfx.spark(v, pan);
      case 'snap': return sfx.snap(v, pan);
      case 'set': return burst({ dur: 0.12, f: 1100, q: 5, gain: g * 0.4, pan, wet: 0.4 });
      default:
    }
  },
  shot(v = 1, pan = 0) { burst({ dur: 0.7, f: 3000, f2: 100, type: 'lowpass', gain: 0.25 + v * 0.75, pan, wet: 0.7 }); tone({ dur: 0.3, f: 130, f2: 38, gain: 0.3 + v * 0.5, pan, wet: 0.5 }); },
  empty() { burst({ dur: 0.04, f: 2400, q: 6, gain: 0.22, wet: 0.5 }); },
  reload() { burst({ dur: 0.05, f: 1800, q: 5, gain: 0.22 }); burst({ dur: 0.06, f: 1200, q: 5, gain: 0.26, at: 0.6 }); burst({ dur: 0.05, f: 2200, q: 5, gain: 0.26, at: 1.35 }); },
  hurt() { burst({ dur: 0.4, f: 400, f2: 90, type: 'lowpass', gain: 0.8, wet: 0.5 }); tone({ dur: 0.9, f: 180, f2: 50, type: 'sawtooth', gain: 0.25, cut: 500, wet: 0.7 }); },
  found() { for (const f of [233, 247, 349]) tone({ dur: 1.4, f, f2: f * 1.04, type: 'sawtooth', gain: 0.07, cut: 900, wet: 0.7, atk: 0.05 }); },
  nothing() { burst({ dur: 0.25, f: 600, q: 0.8, gain: 0.12, atk: 0.05 }); },
  heart(v = 0.5) { tone({ dur: 0.16, f: 60, f2: 40, gain: v, wet: 0.15 }); tone({ dur: 0.16, f: 52, f2: 36, gain: v * 0.7, at: 0.2, wet: 0.15 }); },
  thunder() { burst({ dur: 3.2, f: 240, f2: 40, type: 'lowpass', gain: 0.9, at: 0.25, wet: 0.5 }); burst({ dur: 0.6, f: 900, f2: 120, type: 'lowpass', gain: 0.5, at: 0.2 }); },
  sensor() { tone({ dur: 0.5, f: 880, f2: 1300, gain: 0.08, wet: 0.7 }); tone({ dur: 0.5, f: 880, f2: 1300, gain: 0.05, at: 0.45, wet: 0.7 }); },
  ping() { tone({ dur: 0.3, f: 700, gain: 0.09, wet: 0.7 }); tone({ dur: 0.4, f: 930, gain: 0.09, at: 0.14, wet: 0.7 }); },
  click() { burst({ dur: 0.035, f: 1400, q: 3, gain: 0.12, wet: 0.15 }); },
  kill() { tone({ dur: 2, f: 100, f2: 45, type: 'sawtooth', gain: 0.2, cut: 400, wet: 0.8 }); tone({ dur: 2, f: 106, f2: 48, type: 'sawtooth', gain: 0.16, cut: 400, wet: 0.8 }); },
  /** The gate unlocks: a long, falling horn from far away. */
  siren() {
    for (const [f, at] of [[330, 0], [330, 2.6]]) { tone({ dur: 2.6, f, f2: f * 0.5, type: 'sawtooth', gain: 0.17, cut: 700, wet: 0.85, atk: 0.35, at }); tone({ dur: 2.6, f: f * 1.01, f2: f * 0.51, type: 'square', gain: 0.05, cut: 500, wet: 0.85, atk: 0.35, at }); }
    burst({ dur: 3, f: 200, f2: 60, type: 'lowpass', gain: 0.25, wet: 0.8, atk: 0.5 });
  },
  /** Chain and rusted metal, while someone works at the gate. */
  gate(v = 0.6, pan = 0) {
    const g = 0.1 + v * 0.35;
    burst({ dur: 0.7, f: 1100, f2: 320, q: 6, gain: g * 0.8, pan, atk: 0.08, wet: 0.5 });
    tone({ dur: 0.7, f: 62, f2: 52, type: 'square', gain: g * 0.18, pan, cut: 200, wet: 0.4 });
    burst({ dur: 0.04, f: 2600, q: 8, gain: g * 0.5, pan, at: 0.32, wet: 0.5 });
  },
  /** A generator coughing to life: a low hum with a stuttering clank. */
  machine(v = 0.5, pan = 0) {
    const g = 0.06 + v * 0.25;
    tone({ dur: 1.0, f: 58, f2: 62, type: 'sawtooth', gain: g * 0.5, pan, cut: 180, wet: 0.5, atk: 0.1 });
    burst({ dur: 0.08, f: 900, q: 5, gain: g * 0.6, pan, wet: 0.5 }); burst({ dur: 0.06, f: 1400, q: 6, gain: g * 0.4, pan, at: 0.22, wet: 0.5 });
  },
  /** A missed surge: the machine slams back. */
  bang(v = 0.8, pan = 0) { burst({ dur: 0.5, f: 2000, f2: 150, type: 'lowpass', gain: 0.3 + v * 0.5, pan, wet: 0.7 }); tone({ dur: 0.4, f: 90, f2: 40, gain: 0.3 + v * 0.3, pan, wet: 0.5 }); },
  spark(v = 0.6, pan = 0) { for (let i = 0; i < 5; i++) burst({ dur: 0.04, f: 3000 + Math.random() * 3000, q: 8, gain: (0.08 + v * 0.2) * Math.random(), pan, at: i * 0.05 + Math.random() * 0.04, wet: 0.6 }); },
  snap(v = 0.8, pan = 0) { burst({ dur: 0.08, f: 2400, q: 6, gain: 0.3 + v * 0.4, pan, wet: 0.6 }); tone({ dur: 0.5, f: 220, f2: 60, type: 'square', gain: 0.12, pan, cut: 500, wet: 0.7 }); burst({ dur: 0.4, f: 1800, f2: 400, q: 3, gain: 0.15, pan, at: 0.1, wet: 0.6 }); },
  /** The green window of a surge check. */
  tick() { burst({ dur: 0.03, f: 2600, q: 8, gain: 0.1, wet: 0.2 }); },
  good() { tone({ dur: 0.25, f: 660, f2: 990, gain: 0.08, wet: 0.5 }); },
  pick() { burst({ dur: 0.06, f: 1000, q: 4, gain: 0.18, wet: 0.3 }); tone({ dur: 0.2, f: 400, f2: 600, gain: 0.05, wet: 0.5 }); },
  place() { burst({ dur: 0.14, f: 700, q: 3, gain: 0.18, wet: 0.4 }); },
  /** Power restored: the lights thud on, rising. */
  power() { tone({ dur: 1.4, f: 70, f2: 220, type: 'sawtooth', gain: 0.18, cut: 600, wet: 0.7, atk: 0.1 }); burst({ dur: 1.0, f: 300, f2: 3000, q: 1.5, gain: 0.12, wet: 0.7, atk: 0.3 }); sfx.spark(0.8); },
  switchOn() { tone({ dur: 0.9, f: 110, f2: 330, type: 'sawtooth', gain: 0.1, cut: 800, wet: 0.7, atk: 0.05 }); sfx.spark(0.5); },
  /** The hunter, struck down, then risen: a low roar. */
  roar() { tone({ dur: 1.8, f: 85, f2: 40, type: 'sawtooth', gain: 0.35, cut: 420, wet: 0.8, atk: 0.1 }); tone({ dur: 1.8, f: 90, f2: 44, type: 'square', gain: 0.12, cut: 300, wet: 0.8, atk: 0.1 }); burst({ dur: 1.4, f: 500, f2: 80, type: 'lowpass', gain: 0.4, wet: 0.7 }); },
  knock() { sfx.snap(1); tone({ dur: 2.2, f: 70, f2: 30, gain: 0.5, wet: 0.8 }); },
  shutter() { burst({ dur: 0.9, f: 700, f2: 120, q: 3, gain: 0.5, wet: 0.7, atk: 0.05 }); tone({ dur: 0.7, f: 60, f2: 40, type: 'square', gain: 0.2, cut: 200, wet: 0.5 }); },
  perk() { tone({ dur: 0.9, f: 196, f2: 294, gain: 0.07, wet: 0.9, atk: 0.1 }); },
  /** Slipping out into the light: a pad that rises and fades into silence. */
  escape() { [165, 247, 330, 494].forEach((f, i) => tone({ dur: 4.5, f, f2: f * 1.01, gain: 0.07, wet: 1, atk: 1.2 + i * 0.15 })); },
  breath(v = 0.4) { burst({ dur: 0.55, f: 1300, f2: 800, q: 0.7, gain: 0.05 + v * 0.1, atk: 0.2, wet: 0.2 }); burst({ dur: 0.5, f: 700, f2: 1200, q: 0.7, gain: 0.04 + v * 0.08, at: 0.7, atk: 0.2, wet: 0.2 }); },
  stinger() { tone({ dur: 1.6, f: 55, f2: 36, gain: 0.5, wet: 0.7 }); burst({ dur: 0.9, f: 3200, f2: 700, type: 'lowpass', gain: 0.2, wet: 0.8 }); },
  win() { [110, 165, 220].forEach((f, i) => tone({ dur: 3.5, f, gain: 0.12, wet: 1, atk: 0.9, at: i * 0.35 })); },
  lose() { [98, 92, 73].forEach((f, i) => tone({ dur: 3.5, f, f2: f * 0.9, type: 'triangle', gain: 0.13, wet: 1, atk: 0.8, at: i * 0.4, cut: 500 })); },
};

// ---------- ambience ----------
/** Quiet drone and wind, plus a rare far-off event (creak, drip, rumble, breath). Silence is part of the sound. */
const EVENTS = [
  () => { const p = Math.random() * 1.6 - 0.8, f = 180 + Math.random() * 140; burst({ dur: 1.4, f, f2: f * 0.5, q: 9, gain: 0.06, pan: p, atk: 0.4, wet: 0.9 }); },
  () => { const p = Math.random() * 1.6 - 0.8; tone({ dur: 0.35, f: 1500, f2: 900, gain: 0.05, pan: p, wet: 1 }); },
  () => { burst({ dur: 3, f: 120, f2: 45, type: 'lowpass', gain: 0.22, atk: 1, wet: 0.6 }); },
  () => { const p = Math.random() * 1.6 - 0.8; burst({ dur: 0.9, f: 900, q: 12, gain: 0.04, pan: p, atk: 0.3, wet: 1 }); burst({ dur: 0.5, f: 2400, q: 12, gain: 0.025, pan: p, at: 0.5, wet: 1 }); },
  () => { const p = Math.random() * 1.6 - 0.8; for (let i = 0; i < 4; i++) burst({ dur: 0.05, f: 2000 + Math.random() * 1500, q: 7, gain: 0.04, pan: p, at: i * 0.18, wet: 0.9 }); },
];
export function ambience(weather) {
  stopAmbience();
  if (!ac) return;
  const master = ac.createGain(); master.gain.value = 0; master.connect(bus);
  master.gain.linearRampToValueAtTime(1, ac.currentTime + 3);
  const nodes = [], a = { master, nodes, tension: 0, timer: 0 };
  const osc = (type, f, g, cut) => { const o = ac.createOscillator(), gn = ac.createGain(); o.type = type; o.frequency.value = f; gn.gain.value = g; let n = o; if (cut) { const l = ac.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; o.connect(l); n = l; } n.connect(gn); gn.connect(master); o.start(); nodes.push(o); return gn; };
  a.drone = osc('sine', 41, 0.06); osc('sine', 41.7, 0.05); osc('triangle', 82.4, 0.018, 140);
  // wind: noise through a slowly wandering band
  const w = ac.createBufferSource(), wf = ac.createBiquadFilter(), wg = ac.createGain();
  w.buffer = noiseBuf; w.loop = true; wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = 0.9; wg.gain.value = 0.05;
  w.connect(wf); wf.connect(wg); wg.connect(master); w.start(); nodes.push(w);
  const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.06; lg.gain.value = 260; lfo.connect(lg); lg.connect(wf.frequency); lfo.start(); nodes.push(lfo);
  const lfo2 = ac.createOscillator(), lg2 = ac.createGain(); lfo2.frequency.value = 0.11; lg2.gain.value = 0.03; lfo2.connect(lg2); lg2.connect(wg.gain); lfo2.start(); nodes.push(lfo2);
  if (weather === 'rain' || weather === 'storm') {
    const r = ac.createBufferSource(), rf = ac.createBiquadFilter(), rg = ac.createGain();
    r.buffer = noiseBuf; r.loop = true; rf.type = 'highpass'; rf.frequency.value = 2200; rg.gain.value = 0.035; r.connect(rf); rf.connect(rg); rg.connect(master); r.start(); nodes.push(r);
  }
  // a faint, uneasy high pair that grows with danger
  a.whines = [osc('sine', 2310, 0), osc('sine', 2327, 0)];
  const next = () => { a.timer = setTimeout(() => { if (amb !== a) return; EVENTS[Math.floor(Math.random() * EVENTS.length)](); next(); }, 6000 + Math.random() * 12000); };
  next();
  amb = a;
}
/** 0..1: how close the danger is. Louder drone, a thin whine and a darker wind. */
export function setTension(v) {
  if (!amb || !ac) return;
  v = Math.max(0, Math.min(1, v));
  if (Math.abs(v - amb.tension) < 0.02) return;
  amb.tension = v;
  amb.drone.gain.setTargetAtTime(0.06 + v * 0.1, ac.currentTime, 0.5);
  for (const w of amb.whines) w.gain.setTargetAtTime(v * v * 0.006, ac.currentTime, 0.4);
}
export function stopAmbience() {
  if (!amb) return;
  const a = amb; amb = null; clearTimeout(a.timer);
  if (ac) a.master.gain.setTargetAtTime(0, ac.currentTime, 0.4);
  setTimeout(() => { for (const n of a.nodes) { try { n.stop(); } catch { /* already stopped */ } } a.master.disconnect(); }, 2000);
}
