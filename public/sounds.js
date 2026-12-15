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
function tone(ctx, out, t, { type = 'sine', freq, freqEnd, dur, vol = 0.3, a = 0.005, rel = 0.05 }) {
  const o = osc(ctx, type, freq);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  const g = gain(ctx);
  env(g.gain, t, a, vol, Math.max(0, dur - a - rel), rel);
  chain(o, g, out);
  o.start(t);
  o.stop(t + dur + 0.05);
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

export const SOUNDS = [
  {
    id: 'v8', name: 'V8 Muscle Rev', dur: 4,
    play: (c, o, t) => scriptedEngine(c, o, t, 42, [[0, 1], [0.6, 1], [1.1, 3.2], [1.5, 1.4], [2.1, 3.6], [2.6, 3.4], [4, 1]], 0.55),
  },
  {
    id: 'coldstart', name: 'V8 Cold Start', dur: 4.6,
    play(c, o, t) {
      // starter motor whirring, then the engine catches and flares
      const n = noise(c);
      const f = filt(c, 'bandpass', 500, 2);
      const g = gain(c, 0);
      const am = osc(c, 'square', 9);
      const amg = gain(c, 0.25);
      chain(am, amg, g.gain);
      env(g.gain, t, 0.05, 0.25, 0.8, 0.1);
      chain(n, f, g, o);
      [n, am].forEach((x) => { x.start(t); x.stop(t + 1.1); });
      scriptedEngine(c, o, t + 0.9, 42, [[0, 0.8], [0.25, 2.8], [0.9, 1.6], [2, 1.15], [3.7, 1]], 0.55);
    },
  },
  {
    id: 'v12', name: 'V12 Supercar', dur: 4,
    play: (c, o, t) => scriptedEngine(c, o, t, 62, [[0, 1], [0.4, 1], [1.2, 4.6], [1.35, 3.2], [2.2, 5], [2.35, 3.6], [3, 5.2], [4, 1.2]], 0.45, { grit: 3, bright: 12 }),
  },
  {
    id: 'turbo', name: 'Turbo Blow-Off', dur: 3.4,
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
    id: 'rally', name: 'Rally Throttle Blips', dur: 3.4,
    play: (c, o, t) => scriptedEngine(c, o, t, 50, [[0, 1], [0.3, 1], [0.45, 3.4], [0.75, 1.2], [1.1, 1.2], [1.25, 3.8], [1.55, 1.2], [1.9, 1.2], [2.05, 4.2], [2.45, 1.1], [3.4, 1]], 0.5, { grit: 5, bright: 9 }),
  },
  {
    id: 'bike', name: 'Sport Bike', dur: 3.6,
    play: (c, o, t) => scriptedEngine(c, o, t, 70, [[0, 1], [0.4, 1], [1.0, 4.5], [1.15, 3], [1.8, 5.2], [1.95, 3.6], [2.7, 5.6], [3.6, 1.2]], 0.45, { grit: 6, bright: 10 }),
  },
  {
    id: 'diesel', name: 'Diesel Truck', dur: 4,
    play: (c, o, t) => scriptedEngine(c, o, t, 30, [[0, 1], [0.6, 1], [1.8, 2.4], [2.4, 2.2], [4, 1]], 0.6, { grit: 2, bright: 5 }),
  },
  {
    id: 'idle', name: 'Idle Rumble', dur: 4,
    play: (c, o, t) => scriptedEngine(c, o, t, 38, [[0, 1], [2, 1.08], [4, 1]], 0.55),
  },
  {
    id: 'hyper', name: 'Electric Launch', dur: 3.5,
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
];
