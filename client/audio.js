// Every sound is synthesised, so the game ships no audio files.
let ac = null, out = null, noiseBuf = null, rainG = null, muted = false;

export function unlock() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  const comp = ac.createDynamicsCompressor();
  out = ac.createGain(); out.gain.value = muted ? 0 : 0.9; out.connect(comp); comp.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function setMuted(m) { muted = m; if (out) out.gain.value = m ? 0 : 0.9; }

function chain(gain, pan) {
  const g = ac.createGain(); g.gain.value = gain;
  if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0)); g.connect(p); p.connect(out); } else g.connect(out);
  return g;
}
function burst({ dur = 0.1, f = 800, q = 1, type = 'bandpass', gain = 0.3, pan = 0, at = 0, f2 }) {
  if (!ac) return;
  const t = ac.currentTime + at, s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = chain(1, pan);
  s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl); fl.connect(g); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
function tone({ dur = 0.2, f = 200, f2, type = 'sine', gain = 0.2, pan = 0, at = 0 }) {
  if (!ac) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = chain(1, pan);
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); o.start(t); o.stop(t + dur + 0.02);
}

const SURF = { grass: [500, 0.6], dirt: [400, 0.7], wood: [240, 2], concrete: [900, 1], metal: [1700, 5] };
export const sfx = {
  step(surface, v = 0.1, pan = 0) { const [f, q] = SURF[surface] || SURF.wood; burst({ dur: 0.07, f: f * (0.9 + Math.random() * 0.2), q, gain: v, pan }); },
  noise(kind, v, pan) {
    const g = 0.08 + v * 0.4;
    switch (kind) {
      case 'step': return burst({ dur: 0.09, f: 220, q: 1.4, gain: g, pan });
      case 'run': return burst({ dur: 0.08, f: 380, q: 1, gain: g, pan });
      case 'rustle': burst({ dur: 0.2, f: 2600, q: 0.8, gain: g * 0.7, pan }); return burst({ dur: 0.15, f: 3500, q: 1, gain: g * 0.4, pan, at: 0.08 });
      case 'door': return tone({ dur: 0.5, f: 95, f2: 150, type: 'sawtooth', gain: g * 0.3, pan });
      case 'stone': burst({ dur: 0.05, f: 1800, q: 4, gain: g, pan }); return burst({ dur: 0.04, f: 1500, q: 4, gain: g * 0.6, pan, at: 0.12 });
      case 'glass': burst({ dur: 0.18, f: 5000, type: 'highpass', gain: g * 0.6, pan }); return tone({ dur: 0.12, f: 3100, gain: g * 0.12, pan });
      case 'shot': return sfx.shot(v, pan);
      case 'hide': return tone({ dur: 0.35, f: 130, f2: 80, type: 'sawtooth', gain: g * 0.25, pan });
      case 'search': return burst({ dur: 0.25, f: 700, q: 0.8, gain: g * 0.7, pan });
      default:
    }
  },
  shot(v = 1, pan = 0) { burst({ dur: 0.5, f: 3000, f2: 120, type: 'lowpass', gain: 0.25 + v * 0.75, pan }); tone({ dur: 0.25, f: 130, f2: 40, gain: 0.3 + v * 0.5, pan }); },
  empty() { burst({ dur: 0.03, f: 2400, q: 6, gain: 0.25 }); },
  reload() { burst({ dur: 0.04, f: 1800, q: 5, gain: 0.25 }); burst({ dur: 0.05, f: 1200, q: 5, gain: 0.3, at: 0.6 }); burst({ dur: 0.04, f: 2200, q: 5, gain: 0.3, at: 1.35 }); },
  hurt() { burst({ dur: 0.3, f: 400, f2: 100, type: 'lowpass', gain: 0.8 }); tone({ dur: 0.6, f: 180, f2: 60, type: 'sawtooth', gain: 0.3 }); },
  found() { for (const f of [466, 494, 698]) tone({ dur: 0.9, f, f2: f * 1.06, type: 'sawtooth', gain: 0.1 }); },
  nothing() { burst({ dur: 0.2, f: 600, q: 0.8, gain: 0.15 }); },
  heart(v = 0.5) { tone({ dur: 0.14, f: 62, f2: 42, gain: v }); tone({ dur: 0.14, f: 55, f2: 38, gain: v * 0.7, at: 0.2 }); },
  thunder() { burst({ dur: 2.6, f: 260, f2: 50, type: 'lowpass', gain: 0.9, at: 0.25 }); burst({ dur: 0.5, f: 900, f2: 150, type: 'lowpass', gain: 0.5, at: 0.2 }); },
  sensor() { tone({ dur: 0.35, f: 900, f2: 1400, gain: 0.12 }); tone({ dur: 0.35, f: 900, f2: 1400, gain: 0.07, at: 0.4 }); },
  ping() { tone({ dur: 0.15, f: 720, gain: 0.12 }); tone({ dur: 0.2, f: 960, gain: 0.12, at: 0.12 }); },
  click() { burst({ dur: 0.03, f: 1500, q: 3, gain: 0.15 }); },
  kill() { tone({ dur: 1.2, f: 110, f2: 55, type: 'sawtooth', gain: 0.25 }); tone({ dur: 1.2, f: 116, f2: 58, type: 'sawtooth', gain: 0.2 }); },
  win() { [220, 277, 330, 440].forEach((f, i) => tone({ dur: 0.9, f, type: 'triangle', gain: 0.18, at: i * 0.14 })); },
  lose() { [220, 207, 174, 130].forEach((f, i) => tone({ dur: 1, f, type: 'triangle', gain: 0.18, at: i * 0.2 })); },
};

/** Background drone and wind, plus rain when the weather calls for it. */
export function ambience(weather) {
  stopAmbience();
  if (!ac) return;
  rainG = ac.createGain(); rainG.gain.value = 0; rainG.connect(out);
  rainG.gain.linearRampToValueAtTime(1, ac.currentTime + 2);
  const nodes = [];
  for (const f of [43, 43.7, 64.6]) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = f; g.gain.value = 0.025; const l = ac.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = 160; o.connect(l); l.connect(g); g.connect(rainG); o.start(); nodes.push(o); }
  const hiss = (f, gain, type) => { const s = ac.createBufferSource(), l = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noiseBuf; s.loop = true; l.type = type; l.frequency.value = f; g.gain.value = gain; s.connect(l); l.connect(g); g.connect(rainG); s.start(); nodes.push(s); };
  hiss(300, 0.025, 'lowpass');
  if (weather === 'rain' || weather === 'storm') hiss(1800, 0.05, 'highpass');
  rainG.nodes = nodes;
}
export function stopAmbience() { if (rainG) { for (const n of rainG.nodes || []) n.stop(); rainG.disconnect(); rainG = null; } }
