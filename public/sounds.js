// Engine sounds. Combustion engines run on a physically inspired model in engine-worklet.js;
// this file defines the engine types, the controller the page uses, and the scripted clips.

// ---------- engine types ----------
// cyl: cylinders · banks: exhaust bank per cylinder, in firing order · pipes: exhaust length (m)
// headers: extra header delay per cylinder (s) · pulseDeg: exhaust blow-down width in crank degrees
// jitter: combustion-to-combustion variation · lope: idle speed wobble · crackle: overrun pops
export const ENGINES = {
  v8: { // cross-plane V8: the uneven left/right bank pattern makes the burble
    cyl: 8, banks: [0, 1, 1, 0, 1, 0, 0, 1], pipes: [1.85, 2.2],
    headers: [0, 0.0004, 0.0001, 0.0005, 0.0002, 0.0006, 0, 0.0003],
    bankDelay: [0, 0.0032], bankGain: [1, 0.62], cylVar: 0.18,
    idle: 720, redline: 6600, pulseDeg: 62, jitter: 0.3, lope: 0.05, crackle: 0.7,
    intake: 0.18, intakeHz: 450, mech: 0.04, bright: 2400, gain: 1.6,
    eq: [[70, 5, 0.9], [160, 3, 1.2], [3200, -5, 0.8]],
  },
  v12: { // even-firing V12, flat and smooth, screams at the top
    cyl: 12, banks: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1], pipes: [1.4, 1.45],
    headers: [0, 0.0001, 0.0002, 0.0001, 0, 0.0002, 0.0001, 0, 0.0002, 0.0001, 0, 0.0001],
    bankDelay: [0, 0.0004], bankGain: [1, 0.96], cylVar: 0.05,
    idle: 950, redline: 8800, pulseDeg: 48, jitter: 0.12, lope: 0.01, crackle: 0.5,
    intake: 0.3, intakeHz: 700, mech: 0.05, bright: 5200, gain: 1.5,
    eq: [[120, 3, 1], [900, 3, 1.4], [2600, 2, 1.2]],
  },
  turbo: { // turbo inline-4
    cyl: 4, banks: [0, 0, 0, 0], pipes: [2.5], headers: [0, 0.0002, 0.0001, 0.0003],
    cylVar: 0.08, idle: 850, redline: 7000, pulseDeg: 70, jitter: 0.12, lope: 0.015, crackle: 0.35,
    intake: 0.22, intakeHz: 600, mech: 0.06, bright: 2000, gain: 1.9,
    turbo: 1, bov: 0.5, eq: [[110, 4, 1], [400, 2, 1.4], [3000, -4, 1]],
  },
  boxer: { // turbo flat-4 with unequal-length headers: the off-beat rally rumble
    cyl: 4, banks: [0, 0, 0, 0], pipes: [2.1], headers: [0, 0.0019, 0.0004, 0.0024],
    cylVar: 0.12, idle: 850, redline: 7600, pulseDeg: 64, jitter: 0.22, lope: 0.03, crackle: 1,
    intake: 0.2, intakeHz: 550, mech: 0.05, bright: 2600, gain: 1.8,
    turbo: 0.8, bov: 0.45, eq: [[95, 5, 1], [300, 2, 1.3], [3500, -3, 1]],
  },
  bike: { // high-revving inline-4 motorcycle
    cyl: 4, banks: [0, 0, 0, 0], pipes: [0.95], headers: [0, 0.0001, 0.0001, 0.0002],
    cylVar: 0.06, idle: 1250, redline: 13500, pulseDeg: 44, jitter: 0.15, lope: 0.02, crackle: 0.6,
    intake: 0.45, intakeHz: 900, mech: 0.07, bright: 5500, gain: 1.7,
    eq: [[200, 3, 1], [1200, 3, 1.3], [4000, 1, 1]],
  },
  diesel: { // turbo-diesel inline-6
    cyl: 6, banks: [0, 0, 0, 0, 0, 0], pipes: [3.4], headers: [0, 0.0002, 0.0001, 0.0003, 0.0001, 0.0002],
    cylVar: 0.08, idle: 620, redline: 2700, pulseDeg: 80, jitter: 0.1, lope: 0.02, crackle: 0,
    intake: 0.15, intakeHz: 350, mech: 0.1, knock: 0.22, bright: 1700, gain: 1.9,
    turbo: 0.7, bov: 0.15, eq: [[60, 5, 1], [140, 3, 1.2], [3800, 3, 1.5]],
  },
  flatv8: { // flat-plane V8: even firing per bank, a hard, high-revving scream instead of a burble
    cyl: 8, banks: [0, 1, 0, 1, 0, 1, 0, 1], pipes: [1.3, 1.32],
    headers: [0, 0.0001, 0.0002, 0.0001, 0, 0.0002, 0.0001, 0],
    bankDelay: [0, 0.0006], bankGain: [1, 0.92], cylVar: 0.07,
    idle: 1000, redline: 9000, pulseDeg: 50, jitter: 0.14, lope: 0.015, crackle: 0.8,
    intake: 0.32, intakeHz: 750, mech: 0.05, bright: 4600, gain: 1.6,
    eq: [[140, 3, 1], [700, 3, 1.3], [2400, 3, 1.2]],
  },
  v10: { // naturally aspirated V10: shrill, racing-car howl at the top
    cyl: 10, banks: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1], pipes: [1.2, 1.25],
    headers: [0, 0.0001, 0.0002, 0, 0.0001, 0.0002, 0, 0.0001, 0.0002, 0],
    bankDelay: [0, 0.0005], bankGain: [1, 0.94], cylVar: 0.06,
    idle: 1100, redline: 9600, pulseDeg: 44, jitter: 0.12, lope: 0.012, crackle: 0.55,
    intake: 0.38, intakeHz: 850, mech: 0.05, bright: 6000, gain: 1.5,
    eq: [[160, 2, 1], [1100, 4, 1.4], [3200, 2, 1.2]],
  },
  i6: { // naturally aspirated inline-6: perfectly balanced, silky and smooth
    cyl: 6, banks: [0, 0, 0, 0, 0, 0], pipes: [2.3], headers: [0, 0.0001, 0.0002, 0.0001, 0, 0.0002],
    cylVar: 0.05, idle: 750, redline: 7600, pulseDeg: 58, jitter: 0.1, lope: 0.01, crackle: 0.4,
    intake: 0.3, intakeHz: 600, mech: 0.04, bright: 3600, gain: 1.6,
    eq: [[100, 3, 1], [520, 3, 1.3], [2200, 2, 1.2]],
  },
  rotary: { // two-rotor rotary: short, sharp exhaust pulses; the "brap" at idle, a buzz at the top
    cyl: 4, fireAngles: [0, 180, 360, 540], banks: [0, 0, 0, 0], pipes: [1.7], headers: [0, 0.0006, 0, 0.0006],
    cylVar: 0.2, idle: 950, redline: 9000, pulseDeg: 38, jitter: 0.4, lope: 0.06, crackle: 1,
    intake: 0.3, intakeHz: 650, mech: 0.02, bright: 3400, gain: 1.9,
    eq: [[90, 4, 1], [420, 4, 1.4], [2800, 2, 1.2]],
  },
  twostroke: { // single-cylinder two-stroke: fires every turn, ring-ding-ding and a rasping top end
    cyl: 2, fireAngles: [0, 360], banks: [0, 0], pipes: [1.05], headers: [0, 0],
    cylVar: 0.05, idle: 1600, redline: 11500, pulseDeg: 90, jitter: 0.35, lope: 0.08, crackle: 0.3,
    intake: 0.5, intakeHz: 1100, mech: 0.12, bright: 4200, gain: 2.2,
    eq: [[250, 4, 1.2], [1500, 5, 1.6], [4200, 2, 1]],
  },
};

// ---------- small Web Audio helpers ----------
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
function noise(ctx) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx);
  s.loop = true;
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
function filt(ctx, type, freq, Q = 1, g = 0) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = Q;
  f.gain.value = g;
  return f;
}
function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}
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

// A short stereo "street" reverb so the engine sits in a space instead of inside your head.
const IR = new WeakMap();
function impulse(ctx) {
  let b = IR.get(ctx);
  if (!b) {
    const len = Math.round(ctx.sampleRate * 0.9);
    b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.5);
      [0.011, 0.019, 0.027, 0.041].forEach((s, k) => { d[Math.round(s * ctx.sampleRate) + ch * 37] += 0.6 / (k + 1); });
    }
    IR.set(ctx, b);
  }
  return b;
}

// ---------- loading the engine model ----------
const READY = new WeakMap();
export function loadEngines(ctx) {
  if (!ctx.audioWorklet) return Promise.resolve(false);
  let p = READY.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule('/engine-worklet.js').then(() => true, () => false);
    READY.set(ctx, p);
  }
  return p;
}
let modelOk = new WeakMap();
export async function enginesReady(ctx) {
  const ok = await loadEngines(ctx);
  modelOk.set(ctx, ok);
  return ok;
}

// ---------- engine controller ----------
// "mult" is a simple rev scale the page uses: 1 = idle, about 4.4 = near the redline.
export function buildEngine(ctx, out, type = 'v8') {
  if (type === 'ev') return evEngine(ctx, out);
  if (type === 'scifi') return scifiEngine(ctx, out);
  const cfg = ENGINES[type] || ENGINES.v8;
  const toRpm = (m) => (m < 1 ? cfg.idle * Math.max(0, m) : Math.min(cfg.redline, cfg.idle + ((m - 1) / 3.4) * (cfg.redline * 0.92 - cfg.idle)));
  const master = gain(ctx, 0);

  if (!modelOk.get(ctx)) return fallbackEngine(ctx, out, master, toRpm);

  const node = new AudioWorkletNode(ctx, 'engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: cfg });
  const rpm = node.parameters.get('rpm');
  const thr = node.parameters.get('throttle');
  const ign = node.parameters.get('ignition');
  rpm.value = cfg.idle;
  thr.value = 0;

  let last = node;
  cfg.eq.forEach(([f, g, q]) => { const e = filt(ctx, 'peaking', f, q, g); last.connect(e); last = e; });
  last.connect(master);
  const rev = ctx.createConvolver();
  rev.buffer = impulse(ctx);
  const wet = gain(ctx, 0.14);
  master.connect(out);
  chain(master, rev, wet, out);

  return {
    cfg, master,
    start() {},
    stop(t) {
      const ms = Math.max(0, (t - ctx.currentTime) * 1000) + 200;
      setTimeout(() => { node.port.postMessage('stop'); node.disconnect(); master.disconnect(); wet.disconnect(); }, ms);
    },
    set(m, t) { rpm.setValueAtTime(toRpm(m), t); },
    ramp(m, t) { rpm.linearRampToValueAtTime(toRpm(m), t); },
    glide(m, t, tc) {
      rpm.cancelScheduledValues(t);
      rpm.setValueAtTime(rpm.value, t);
      rpm.setTargetAtTime(toRpm(m), t, tc);
    },
    throttle(v, t, tc = 0.03) {
      thr.cancelScheduledValues(t);
      thr.setTargetAtTime(Math.max(0, Math.min(1, v)), t, tc);
    },
    throttleAt(v, t, tc = 0.03) { thr.setTargetAtTime(v, t, tc); },
    rpmAt(r, t) { rpm.setValueAtTime(r, t); },
    rpmRamp(r, t) { rpm.linearRampToValueAtTime(r, t); },
    ignition(on, t) { ign.setValueAtTime(on ? 1 : 0, t); },
    toRpm,
  };
}

// Live electric motor: whine that climbs with motor speed, louder under load, plus road/wind hiss.
function evEngine(ctx, out) {
  const cfg = { idle: 400, redline: 16000 };
  const toRpm = (m) => (m < 1 ? cfg.idle * Math.max(0, m) : Math.min(cfg.redline, cfg.idle + ((m - 1) / 3.4) * (cfg.redline * 0.92 - cfg.idle)));
  const hz = (r) => 90 + r * 0.11; // motor whine fundamental
  const master = gain(ctx, 0);
  const load = gain(ctx, 0.3);
  const parts = [[1, 'triangle', 0.5], [2, 'sine', 0.22], [3, 'sine', 0.1], [7.5, 'sine', 0.025]].map(([k, type, v]) => {
    const o = osc(ctx, type, hz(cfg.idle) * k);
    const g = gain(ctx, v);
    chain(o, g, load);
    return [o, k];
  });
  const n = noise(ctx);
  const nf = filt(ctx, 'bandpass', 600, 0.6);
  const ng = gain(ctx, 0.02);
  chain(n, nf, ng, master);
  chain(load, master, out);
  const each = (fn) => parts.forEach(([o, k]) => fn(o.frequency, k));
  const noiseFor = (r) => 0.02 + 0.12 * (r / cfg.redline);
  return {
    cfg, master, toRpm,
    start(t) { parts.forEach(([o]) => o.start(t)); n.start(t); },
    stop(t) { parts.forEach(([o]) => o.stop(t)); n.stop(t); },
    set(m, t) { const r = toRpm(m); each((p, k) => p.setValueAtTime(hz(r) * k, t)); ng.gain.setValueAtTime(noiseFor(r), t); },
    ramp(m, t) { const r = toRpm(m); each((p, k) => p.linearRampToValueAtTime(hz(r) * k, t)); ng.gain.linearRampToValueAtTime(noiseFor(r), t); },
    glide(m, t, tc) {
      const r = toRpm(m);
      each((p, k) => { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); p.setTargetAtTime(hz(r) * k, t, tc); });
      ng.gain.setTargetAtTime(noiseFor(r), t, tc);
    },
    throttle(v, t, tc = 0.05) { load.gain.cancelScheduledValues(t); load.gain.setTargetAtTime(0.15 + 0.85 * v, t, tc); },
    throttleAt(v, t, tc = 0.05) { load.gain.setTargetAtTime(0.15 + 0.85 * v, t, tc); },
    rpmAt() {}, rpmRamp() {}, ignition() {},
  };
}

// Sci-fi drive: detuned synth voices with a wobble that speeds up with revs, plus a sub hum.
function scifiEngine(ctx, out) {
  const cfg = { idle: 600, redline: 14000 };
  const toRpm = (m) => (m < 1 ? cfg.idle * Math.max(0, m) : Math.min(cfg.redline, cfg.idle + ((m - 1) / 3.4) * (cfg.redline * 0.92 - cfg.idle)));
  const hz = (r) => 55 + r * 0.045;
  const master = gain(ctx, 0);
  const load = gain(ctx, 0.35);
  const lp = filt(ctx, 'lowpass', 900, 6);
  const parts = [[1, 'sawtooth', 0.12, -9], [1, 'sawtooth', 0.12, 9], [2, 'square', 0.045, 0], [0.5, 'sine', 0.3, 0]].map(([k, type, v, det]) => {
    const o = osc(ctx, type, hz(cfg.idle) * k);
    o.detune.value = det;
    const g = gain(ctx, v);
    chain(o, g, lp);
    return [o, k];
  });
  const lfo = osc(ctx, 'sine', 3);
  const lfoAmt = gain(ctx, 220);
  chain(lfo, lfoAmt, lp.frequency);
  const shimmer = osc(ctx, 'sine', 2400);
  const shG = gain(ctx, 0.0);
  chain(shimmer, shG, master);
  chain(lp, load, master, out);
  const rev = ctx.createConvolver();
  rev.buffer = impulse(ctx);
  chain(master, rev, gain(ctx, 0.35), out);
  const each = (fn) => parts.forEach(([o, k]) => fn(o.frequency, k));
  const apply = (r, t, how, tc) => {
    const f = (p, v) => (how === 'set' ? p.setValueAtTime(v, t) : how === 'ramp' ? p.linearRampToValueAtTime(v, t) : (p.cancelScheduledValues(t), p.setValueAtTime(p.value, t), p.setTargetAtTime(v, t, tc)));
    each((p, k) => f(p, hz(r) * k));
    f(lp.frequency, 500 + r * 0.35);
    f(lfo.frequency, 2 + r / 900);
    f(shimmer.frequency, 1800 + r * 0.4);
    f(shG.gain, 0.01 * (r / cfg.redline));
  };
  return {
    cfg, master, toRpm,
    start(t) { parts.forEach(([o]) => o.start(t)); lfo.start(t); shimmer.start(t); },
    stop(t) { parts.forEach(([o]) => o.stop(t)); lfo.stop(t); shimmer.stop(t); },
    set(m, t) { apply(toRpm(m), t, 'set'); },
    ramp(m, t) { apply(toRpm(m), t, 'ramp'); },
    glide(m, t, tc) { apply(toRpm(m), t, 'glide', tc); },
    throttle(v, t, tc = 0.05) { load.gain.cancelScheduledValues(t); load.gain.setTargetAtTime(0.2 + 0.8 * v, t, tc); },
    throttleAt(v, t, tc = 0.05) { load.gain.setTargetAtTime(0.2 + 0.8 * v, t, tc); },
    rpmAt() {}, rpmRamp() {}, ignition() {},
  };
}

// Simple oscillator engine for browsers without AudioWorklet.
function fallbackEngine(ctx, out, master, toRpm) {
  const o1 = osc(ctx, 'sawtooth', 40), o2 = osc(ctx, 'square', 20);
  const lp = filt(ctx, 'lowpass', 400, 2);
  o1.connect(lp); o2.connect(lp);
  chain(lp, master, out);
  const f = (m) => toRpm(m) / 60 * 2;
  const params = [[o1.frequency, 1], [o2.frequency, 0.5], [lp.frequency, 8]];
  const noop = () => {};
  return {
    master, cfg: {},
    start(t) { o1.start(t); o2.start(t); },
    stop(t) { o1.stop(t); o2.stop(t); },
    set(m, t) { params.forEach(([p, k]) => p.setValueAtTime(f(m) * k, t)); },
    ramp(m, t) { params.forEach(([p, k]) => p.linearRampToValueAtTime(f(m) * k, t)); },
    glide(m, t, tc) { params.forEach(([p, k]) => { p.cancelScheduledValues(t); p.setTargetAtTime(f(m) * k, t, tc); }); },
    throttle: noop, throttleAt: noop, rpmAt: noop, rpmRamp: noop, ignition: noop, toRpm,
  };
}

// Play a scripted clip: curve is [[time, revs]...]. Throttle follows the curve:
// open while revs climb, shut while they fall (which brings the pops and blow-off), light when steady.
function clip(ctx, out, t, type, curve, vol = 0.8, { ignitionAt = 0 } = {}) {
  const e = buildEngine(ctx, out, type);
  const end = curve[curve.length - 1][0];
  e.set(curve[0][1], t);
  curve.slice(1).forEach(([time, m]) => e.ramp(m, t + time));
  for (let i = 0; i < curve.length - 1; i++) {
    const d = curve[i + 1][1] - curve[i][1];
    e.throttleAt(d > 0.05 ? 1 : d < -0.05 ? 0 : 0.12, t + curve[i][0], 0.02);
  }
  e.throttleAt(0, t + end - 0.1, 0.05);
  if (ignitionAt) { e.ignition(false, t); e.ignition(true, t + ignitionAt); }
  env(e.master.gain, t, 0.05, vol, end - 0.45, 0.4);
  e.start(t);
  e.stop(t + end + 0.1);
  return e;
}

// ---------- clips shown on the page ----------
export const SOUNDS = [
  {
    id: 'v8', name: 'V8 Muscle Rev', engine: 'v8', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'v8', [[0, 1], [0.8, 1], [1.25, 3.4], [1.7, 1.3], [2.2, 3.9], [2.55, 3.8], [3.2, 1.2], [4.5, 1]]),
  },
  {
    id: 'coldstart', name: 'V8 Cold Start', engine: 'v8', dur: 5,
    play: (c, o, t) => clip(c, o, t, 'v8', [[0, 0.25], [0.9, 0.25], [1.15, 2.6], [1.8, 1.7], [3, 1.25], [5, 1.15]], 0.8, { ignitionAt: 0.95 }),
  },
  {
    id: 'v12', name: 'V12 Supercar', engine: 'v12', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'v12', [[0, 1], [0.5, 1], [1.3, 4.3], [1.42, 3.1], [2.2, 4.4], [2.32, 3.3], [3.1, 4.4], [3.6, 1.6], [4.5, 1]]),
  },
  {
    id: 'turbo', name: 'Turbo Blow-Off', engine: 'turbo', dur: 4,
    play: (c, o, t) => clip(c, o, t, 'turbo', [[0, 1], [0.4, 1], [1.9, 4.2], [2.05, 2], [2.9, 1.2], [4, 1]]),
  },
  {
    id: 'rally', name: 'Rally Throttle Blips', engine: 'boxer', dur: 4,
    play: (c, o, t) => clip(c, o, t, 'boxer', [[0, 1], [0.4, 1], [0.6, 3.3], [0.95, 1.3], [1.3, 1.3], [1.5, 3.8], [1.85, 1.3], [2.2, 1.3], [2.45, 4.2], [2.9, 1.2], [4, 1]]),
  },
  {
    id: 'bike', name: 'Sport Bike', engine: 'bike', dur: 4,
    play: (c, o, t) => clip(c, o, t, 'bike', [[0, 1], [0.4, 1], [1.0, 4.2], [1.12, 2.9], [1.8, 4.3], [1.92, 3.2], [2.7, 4.4], [3.2, 1.4], [4, 1]]),
  },
  {
    id: 'diesel', name: 'Diesel Truck', engine: 'diesel', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'diesel', [[0, 1], [0.7, 1], [2.2, 3.6], [2.6, 3.4], [3.3, 1.3], [4.5, 1]]),
  },
  {
    id: 'flatv8', name: 'Flat-Plane V8', engine: 'flatv8', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'flatv8', [[0, 1], [0.5, 1], [1.4, 4.3], [1.52, 3.2], [2.3, 4.4], [2.42, 3.3], [3.2, 4.4], [3.7, 1.4], [4.5, 1]]),
  },
  {
    id: 'v10', name: 'V10 Howl', engine: 'v10', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'v10', [[0, 1], [0.4, 1], [1.3, 4.4], [1.4, 3.3], [2.2, 4.45], [2.3, 3.4], [3.1, 4.45], [3.6, 1.5], [4.5, 1]]),
  },
  {
    id: 'i6', name: 'Silky Inline-6', engine: 'i6', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'i6', [[0, 1], [0.6, 1], [1.9, 4.1], [2.05, 3], [2.9, 4.2], [3.5, 1.3], [4.5, 1]]),
  },
  {
    id: 'rotary', name: 'Rotary Brap', engine: 'rotary', dur: 4.5,
    play: (c, o, t) => clip(c, o, t, 'rotary', [[0, 1], [0.8, 1], [1.0, 2.6], [1.3, 1.1], [1.9, 1.1], [2.6, 4.4], [3.1, 1.6], [4.5, 1]]),
  },
  {
    id: 'twostroke', name: 'Two-Stroke Dirt Bike', engine: 'twostroke', dur: 4,
    play: (c, o, t) => clip(c, o, t, 'twostroke', [[0, 1], [0.4, 1], [0.6, 3.2], [0.9, 1.2], [1.3, 1.2], [2.3, 4.3], [2.45, 3.2], [3.2, 4.3], [3.6, 1.2], [4, 1]]),
  },
  {
    id: 'scifi', name: 'Sci-Fi Drive', engine: 'scifi', dur: 4,
    play: (c, o, t) => clip(c, o, t, 'scifi', [[0, 1], [0.4, 1], [2.2, 4.2], [2.8, 3.8], [3.6, 1.2], [4, 1]], 0.7),
  },
  {
    id: 'idle', name: 'Idle Rumble', engine: 'v8', dur: 5,
    play: (c, o, t) => clip(c, o, t, 'v8', [[0, 1], [5, 1]]),
  },
  {
    id: 'hyper', name: 'Electric Launch', engine: 'ev', dur: 3.5,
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
