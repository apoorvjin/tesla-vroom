// All sounds are synthesized live with the Web Audio API: no audio files to host or license.
// Each sound: play(ctx, out, t) schedules nodes on any BaseAudioContext (live or offline).

const NOISE = new WeakMap();
function noiseBuffer(ctx) {
  let b = NOISE.get(ctx);
  if (!b) {
    const len = ctx.sampleRate * 2;
    b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    NOISE.set(ctx, b);
  }
  return b;
}
function noise(ctx, loop = true) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx);
  s.loop = loop;
  return s;
}
function osc(ctx, type, freq) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}
function gain(ctx, v = 0) {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}
function filt(ctx, type, freq, Q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = Q;
  return f;
}
function shaper(ctx, amount) {
  const ws = ctx.createWaveShaper();
  const c = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i * 2) / 1024 - 1;
    c[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
  }
  ws.curve = c;
  return ws;
}
function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}
// Attack / hold / release envelope on a gain param.
function env(param, t, a, peak, hold, rel) {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.setValueAtTime(peak, t + a + hold);
  param.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
}
const NOTES = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
function hz(n) {
  const m = /^([A-G])(#|b)?(\d)$/.exec(n);
  let semi = NOTES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * Math.pow(2, semi / 12);
}
function tone(ctx, out, t, { type = 'sine', freq, freqEnd, dur, vol = 0.3, a = 0.005, rel = 0.05 }) {
  const o = osc(ctx, type, freq);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  const g = gain(ctx);
  env(g.gain, t, a, vol, Math.max(0, dur - a - rel), rel);
  chain(o, g, out);
  o.start(t);
  o.stop(t + dur + 0.05);
}
function bell(ctx, out, t, freq, dur = 1.5, vol = 0.25) {
  [[1, 1], [2.76, 0.4], [5.4, 0.2], [8.93, 0.08]].forEach(([r, v]) => {
    const o = osc(ctx, 'sine', freq * r);
    const g = gain(ctx);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur / r ** 0.5);
    chain(o, g, out);
    o.start(t);
    o.stop(t + dur + 0.1);
  });
}
function burst(ctx, out, t, { freq = 2000, type = 'bandpass', Q = 1, dur = 0.05, vol = 0.3 }) {
  const n = noise(ctx, false);
  const f = filt(ctx, type, freq, Q);
  const g = gain(ctx);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  chain(n, f, g, out);
  n.start(t, Math.random() * 1.5);
  n.stop(t + dur + 0.02);
}

// Combustion-engine voice; pitch follows an "rpm" multiplier.
export function buildEngine(ctx, out, base, { grit = 4, bright = 8 } = {}) {
  const o1 = osc(ctx, 'sawtooth', base);
  const o2 = osc(ctx, 'square', base / 2);
  const o3 = osc(ctx, 'sawtooth', base * 1.012);
  const lfo = osc(ctx, 'square', base / 2);
  const mix = gain(ctx, 0.3);
  const amp = gain(ctx, 0.65);
  const lfoG = gain(ctx, 0.35);
  const lp = filt(ctx, 'lowpass', base * bright, 2);
  const master = gain(ctx, 0);
  [o1, o2, o3].forEach((o) => o.connect(mix));
  chain(mix, amp, shaper(ctx, grit), lp, master, out);
  chain(lfo, lfoG, amp.gain);
  const params = [[o1.frequency, 1], [o2.frequency, 0.5], [o3.frequency, 1.012], [lfo.frequency, 0.5], [lp.frequency, bright]];
  const osci = [o1, o2, o3, lfo];
  return {
    master,
    start(t) { osci.forEach((o) => o.start(t)); },
    stop(t) { osci.forEach((o) => o.stop(t)); },
    ramp(mult, t) { params.forEach(([p, f]) => p.linearRampToValueAtTime(Math.min(base * mult * f, 18000), t)); },
    set(mult, t) { params.forEach(([p, f]) => p.setValueAtTime(Math.min(base * mult * f, 18000), t)); },
    // Live control: glide toward an rpm from wherever it is now.
    glide(mult, t, tc) {
      params.forEach(([p, f]) => {
        p.cancelScheduledValues(t);
        p.setValueAtTime(p.value, t);
        p.setTargetAtTime(Math.min(base * mult * f, 18000), t, tc);
      });
    },
  };
}
function scriptedEngine(ctx, out, t, base, curve, vol = 0.5, opts) {
  const e = buildEngine(ctx, out, base, opts);
  const end = curve[curve.length - 1][0];
  e.set(curve[0][1], t);
  curve.slice(1).forEach(([time, m]) => e.ramp(m, t + time));
  env(e.master.gain, t, 0.15, vol, end - 0.6, 0.45);
  e.start(t);
  e.stop(t + end + 0.1);
  return e;
}

export const CATEGORIES = [
  { id: 'all', name: 'All' },
  { id: 'engine', name: 'Engines' },
  { id: 'horn', name: 'Horns' },
  { id: 'chime', name: 'Lock Chimes' },
  { id: 'scifi', name: 'Sci-Fi' },
  { id: 'fun', name: 'Fun' },
  { id: 'fav', name: '★ Favorites' },
];

export const SOUNDS = [
  {
    id: 'v8', name: 'V8 Muscle Rev', cat: 'engine', icon: 'engine', dur: 4,
    play: (c, o, t) => scriptedEngine(c, o, t, 42, [[0, 1], [0.6, 1], [1.1, 3.2], [1.5, 1.4], [2.1, 3.6], [2.6, 3.4], [4, 1]], 0.55),
  },
  {
    id: 'bike', name: 'Sport Bike', cat: 'engine', icon: 'engine', dur: 3.6,
    play: (c, o, t) => scriptedEngine(c, o, t, 70, [[0, 1], [0.4, 1], [1.0, 4.5], [1.15, 3], [1.8, 5.2], [1.95, 3.6], [2.7, 5.6], [3.6, 1.2]], 0.45, { grit: 6, bright: 10 }),
  },
  {
    id: 'turbo', name: 'Turbo Blow-Off', cat: 'engine', icon: 'engine', dur: 3.4,
    play(c, o, t) {
      scriptedEngine(c, o, t, 55, [[0, 1], [0.3, 1], [1.6, 4], [1.7, 1.6], [3.4, 1]], 0.45);
      tone(c, o, t + 0.3, { type: 'sine', freq: 1800, freqEnd: 7000, dur: 1.35, vol: 0.05, a: 0.4 });
      const n = noise(c);
      const f = filt(c, 'bandpass', 3500, 0.8);
      f.frequency.exponentialRampToValueAtTime(900, t + 2.3);
      const g = gain(c);
      env(g.gain, t + 1.62, 0.02, 0.45, 0.05, 0.55);
      chain(n, f, g, o);
      n.start(t + 1.6);
      n.stop(t + 2.5);
    },
  },
  {
    id: 'idle', name: 'Idle Rumble', cat: 'engine', icon: 'engine', dur: 4,
    play: (c, o, t) => scriptedEngine(c, o, t, 38, [[0, 1], [2, 1.08], [4, 1]], 0.55),
  },
  {
    id: 'hyper', name: 'Hyper EV Launch', cat: 'engine', icon: 'bolt', dur: 3.5,
    play(c, o, t) {
      [1, 1.5, 2.01].forEach((r, i) => {
        tone(c, o, t, { type: i ? 'sine' : 'triangle', freq: 120 * r, freqEnd: 1500 * r, dur: 3.2, vol: 0.18 / (i + 1), a: 0.3, rel: 0.6 });
      });
      const n = noise(c);
      const f = filt(c, 'bandpass', 400, 0.7);
      f.frequency.exponentialRampToValueAtTime(5000, t + 3);
      const g = gain(c);
      env(g.gain, t, 0.8, 0.12, 1.8, 0.7);
      chain(n, f, g, o);
      n.start(t);
      n.stop(t + 3.5);
    },
  },
  {
    id: 'horn', name: 'Classic Honk', cat: 'horn', icon: 'horn', dur: 1,
    play(c, o, t) {
      const lp = filt(c, 'lowpass', 2200, 1);
      const g = gain(c);
      env(g.gain, t, 0.02, 0.35, 0.75, 0.1);
      chain(lp, shaper(c, 2), g, o);
      [392, 494].forEach((f) => { const x = osc(c, 'square', f); x.connect(lp); x.start(t); x.stop(t + 1); });
    },
  },
  {
    id: 'honk2', name: 'Double Beep', cat: 'horn', icon: 'horn', dur: 0.8,
    play(c, o, t) {
      [0, 0.35].forEach((d) => [392, 494].forEach((f) => tone(c, o, t + d, { type: 'square', freq: f, dur: 0.22, vol: 0.14 })));
    },
  },
  {
    id: 'airhorn', name: 'Air Horn', cat: 'horn', icon: 'horn', dur: 1.8,
    play(c, o, t) {
      const lp = filt(c, 'lowpass', 3000, 1);
      const g = gain(c);
      env(g.gain, t, 0.04, 0.32, 1.4, 0.3);
      chain(lp, g, o);
      [220, 277.2, 330, 440].forEach((f) => {
        const x = osc(c, 'sawtooth', f * 0.94);
        x.frequency.exponentialRampToValueAtTime(f, t + 0.08);
        x.connect(lp);
        x.start(t);
        x.stop(t + 1.8);
      });
    },
  },
  {
    id: 'race', name: 'Race Start', cat: 'horn', icon: 'flag', dur: 3.6,
    play(c, o, t) {
      [0, 1, 2].forEach((i) => tone(c, o, t + i, { type: 'square', freq: 440, dur: 0.35, vol: 0.18 }));
      tone(c, o, t + 3, { type: 'square', freq: 880, dur: 0.6, vol: 0.2 });
    },
  },
  {
    id: 'chime1', name: 'Crystal Lock', cat: 'chime', icon: 'lock', dur: 2,
    play(c, o, t) { ['C6', 'E6', 'G6', 'C7'].forEach((n, i) => bell(c, o, t + i * 0.1, hz(n), 1.6, 0.18)); },
  },
  {
    id: 'chime2', name: 'Doorbell', cat: 'chime', icon: 'bell', dur: 2.2,
    play(c, o, t) { bell(c, o, t, hz('E5'), 1.6, 0.3); bell(c, o, t + 0.55, hz('C5'), 1.6, 0.3); },
  },
  {
    id: 'chime3', name: 'Coin Pickup', cat: 'chime', icon: 'coin', dur: 0.6,
    play(c, o, t) {
      tone(c, o, t, { type: 'square', freq: 988, dur: 0.08, vol: 0.15 });
      tone(c, o, t + 0.08, { type: 'square', freq: 1319, dur: 0.45, vol: 0.15, rel: 0.35 });
    },
  },
  {
    id: 'chime4', name: 'Power Up', cat: 'chime', icon: 'bolt', dur: 0.8,
    play(c, o, t) { ['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'].forEach((n, i) => tone(c, o, t + i * 0.06, { type: 'square', freq: hz(n), dur: 0.1, vol: 0.12 })); },
  },
  {
    id: 'chime5', name: 'Sci-Fi Lock', cat: 'chime', icon: 'lock', dur: 1,
    play(c, o, t) {
      const car = osc(c, 'sine', 1200);
      car.frequency.exponentialRampToValueAtTime(220, t + 0.7);
      const mod = osc(c, 'sine', 60);
      const mg = gain(c, 300);
      chain(mod, mg, car.frequency);
      const g = gain(c);
      env(g.gain, t, 0.01, 0.3, 0.5, 0.35);
      chain(car, g, o);
      [car, mod].forEach((x) => { x.start(t); x.stop(t + 1); });
    },
  },
  {
    id: 'laser', name: 'Laser Blast', cat: 'scifi', icon: 'star', dur: 0.8,
    play(c, o, t) { [0, 0.22, 0.44].forEach((d) => tone(c, o, t + d, { type: 'square', freq: 2200, freqEnd: 140, dur: 0.18, vol: 0.12 })); },
  },
  {
    id: 'rocket', name: 'Rocket Liftoff', cat: 'scifi', icon: 'rocket', dur: 4.5,
    play(c, o, t) {
      const n = noise(c);
      const f = filt(c, 'bandpass', 150, 0.6);
      f.frequency.exponentialRampToValueAtTime(2500, t + 4);
      const g = gain(c);
      env(g.gain, t, 1.5, 0.7, 1.8, 1.1);
      chain(n, f, g, o);
      n.start(t);
      n.stop(t + 4.5);
      tone(c, o, t, { type: 'sine', freq: 45, freqEnd: 70, dur: 4.4, vol: 0.4, a: 1, rel: 1.2 });
    },
  },
  {
    id: 'warp', name: 'Warp Drive', cat: 'scifi', icon: 'rocket', dur: 3,
    play(c, o, t) {
      [1, 1.5, 2].forEach((r) => tone(c, o, t, { type: 'sawtooth', freq: 60 * r, freqEnd: 900 * r, dur: 2.8, vol: 0.07, a: 0.5, rel: 0.4 }));
      tone(c, o, t + 2.6, { type: 'sine', freq: 2000, freqEnd: 60, dur: 0.4, vol: 0.3 });
    },
  },
  {
    id: 'whoosh', name: 'Whoosh', cat: 'scifi', icon: 'wind', dur: 1.3,
    play(c, o, t) {
      const n = noise(c);
      const f = filt(c, 'bandpass', 300, 1.5);
      f.frequency.exponentialRampToValueAtTime(4000, t + 0.6);
      f.frequency.exponentialRampToValueAtTime(300, t + 1.2);
      const g = gain(c);
      env(g.gain, t, 0.55, 0.8, 0, 0.65);
      chain(n, f, g, o);
      n.start(t);
      n.stop(t + 1.3);
    },
  },
  {
    id: 'fart', name: 'Whoopee', cat: 'fun', icon: 'cloud', dur: 1.3,
    play(c, o, t) {
      const x = osc(c, 'sawtooth', 95);
      x.frequency.linearRampToValueAtTime(70, t + 1.1);
      [[11, 22], [27, 9]].forEach(([r, d]) => { const l = osc(c, 'sine', r); const lg = gain(c, d); chain(l, lg, x.frequency); l.start(t); l.stop(t + 1.3); });
      const lp = filt(c, 'lowpass', 420, 4);
      const g = gain(c);
      env(g.gain, t, 0.03, 0.6, 0.85, 0.3);
      chain(x, shaper(c, 3), lp, g, o);
      x.start(t);
      x.stop(t + 1.3);
    },
  },
  {
    id: 'drumroll', name: 'Drum Roll + Crash', cat: 'fun', icon: 'drum', dur: 3.2,
    play(c, o, t) {
      let time = 0;
      while (time < 1.6) {
        burst(c, o, t + time, { freq: 1800, Q: 0.7, dur: 0.07, vol: 0.12 + time * 0.15 });
        time += 0.12 - time * 0.055;
      }
      burst(c, o, t + 1.7, { type: 'highpass', freq: 5000, dur: 1.5, vol: 0.5 });
      tone(c, o, t + 1.7, { type: 'sine', freq: 150, freqEnd: 40, dur: 0.4, vol: 0.8 });
    },
  },
  {
    id: 'applause', name: 'Applause', cat: 'fun', icon: 'hands', dur: 3,
    play(c, o, t) {
      for (let i = 0; i < 260; i++) {
        const d = Math.random() * 2.7;
        burst(c, o, t + d, { freq: 900 + Math.random() * 1800, Q: 1.2, dur: 0.03, vol: (0.1 + Math.random() * 0.12) * Math.min(1, (2.9 - d) * 1.5) });
      }
    },
  },
  {
    id: 'tune', name: 'Road Trip Tune', cat: 'fun', icon: 'music', dur: 3.2,
    play(c, o, t) {
      const mel = [['G4', 1], ['C5', 1], ['E5', 1], ['G5', 2], ['E5', 1], ['G5', 3], ['A5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['C5', 4]];
      let time = 0;
      const beat = 0.18;
      mel.forEach(([n, len]) => {
        tone(c, o, t + time, { type: 'triangle', freq: hz(n), dur: len * beat * 0.95, vol: 0.3 });
        tone(c, o, t + time, { type: 'square', freq: hz(n) / 2, dur: len * beat * 0.6, vol: 0.05 });
        time += len * beat;
      });
    },
  },
  {
    id: 'thunder', name: 'Thunder', cat: 'fun', icon: 'cloud', dur: 4.5,
    play(c, o, t) {
      burst(c, o, t, { type: 'highpass', freq: 1500, dur: 0.4, vol: 0.5 });
      const n = noise(c);
      const f = filt(c, 'lowpass', 280, 0.8);
      const g = gain(c);
      g.gain.setValueAtTime(0.0001, t);
      [0.1, 0.5, 0.9, 1.6, 2.4, 3.3].forEach((d, i) => g.gain.linearRampToValueAtTime(i % 2 ? 0.5 : 1.1, t + d));
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4.4);
      chain(n, f, g, o);
      n.start(t);
      n.stop(t + 4.5);
    },
  },
  {
    id: 'heart', name: 'Heartbeat', cat: 'fun', icon: 'heart', dur: 2.6,
    play(c, o, t) {
      [0, 0.85, 1.7].forEach((d) => {
        tone(c, o, t + d, { type: 'sine', freq: 70, freqEnd: 45, dur: 0.15, vol: 0.9 });
        tone(c, o, t + d + 0.22, { type: 'sine', freq: 60, freqEnd: 40, dur: 0.15, vol: 0.7 });
      });
    },
  },
];
