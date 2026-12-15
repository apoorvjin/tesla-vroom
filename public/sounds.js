// Engine sounds from real recordings (CC0, from Freesound.org; see the credits on the page).
// Tiles play trimmed recordings. The live engine behind the Rev Pad and Drive Sync blends a
// recorded idle loop and a recorded held-rev loop, pitch-shifting both as the revs change.

const TILES = [
  { id: 'v8-rev', name: 'V8 Big-Block Rev', file: '/sounds/v8-rev.mp3', dur: 3.8 },
  { id: 'v8-coldstart', name: 'V8 Cold Start', file: '/sounds/v8-coldstart.mp3', dur: 10.0 },
  { id: 'v8-openheader', name: 'Open-Header V8s', file: '/sounds/v8-openheader.mp3', dur: 8.5 },
  { id: 'v8-idle', name: 'V8 Idle Rumble', file: '/sounds/v8-idle.mp3', dur: 9.0 },
  { id: 'super-revs', name: 'Supercar Revs', file: '/sounds/super-revs.mp3', dur: 9.4 },
  { id: 'super-start', name: 'Supercar Start-Up', file: '/sounds/super-start.mp3', dur: 7.7 },
  { id: 'super-launch', name: 'Supercar Launch', file: '/sounds/super-launch.mp3', dur: 11.6 },
  { id: 'turbo-boxer', name: 'Turbo Boxer Revs', file: '/sounds/turbo-boxer.mp3', dur: 14.5 },
  { id: 'turbo-dyno', name: 'Turbo Dyno Pull', file: '/sounds/turbo-dyno.mp3', dur: 9.0 },
  { id: 'bike-revs', name: 'Motorcycle Revs', file: '/sounds/bike-revs.mp3', dur: 12.0 },
  { id: 'diesel-start', name: 'Diesel Truck Start', file: '/sounds/diesel-start.mp3', dur: 4.5 },
  { id: 'diesel-rev', name: 'Diesel Truck Rev', file: '/sounds/diesel-rev.mp3', dur: 6.4 },
];

// ---------- loading ----------
const CACHE = new WeakMap(); // ctx -> Map(url -> Promise<AudioBuffer>)
function buffer(ctx, url) {
  let m = CACHE.get(ctx);
  if (!m) { m = new Map(); CACHE.set(ctx, m); }
  if (!m.has(url)) {
    m.set(url, fetch(url).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a)).catch((e) => { m.delete(url); throw e; }));
  }
  return m.get(url);
}

export const SOUNDS = TILES.map((t) => ({
  ...t,
  load: (ctx) => buffer(ctx, t.file),
  async play(ctx, out, when) {
    const b = await buffer(ctx, t.file);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(out);
    s.start(when);
    return s;
  },
}));

// ---------- live engine ----------
// idleRpm / highRpm: the engine speed each loop was recorded at (estimated from its firing frequency).
// maxRpm: highest speed we pitch the high loop up to before it stops sounding natural.
export const ENGINES = {
  v8: { idle: '/sounds/v8-idle-loop.wav', high: '/sounds/v8-high-loop.wav', idleRpm: 573, highRpm: 4450, maxRpm: 6000 },
  turbo: { idle: '/sounds/turbo-idle-loop.wav', high: '/sounds/turbo-high-loop.wav', idleRpm: 726, highRpm: 2043, maxRpm: 3500 },
};

export function loadEngines(ctx) {
  return Promise.all(Object.values(ENGINES).flatMap((e) => [buffer(ctx, e.idle), buffer(ctx, e.high)]));
}
export async function enginesReady(ctx) {
  try { await loadEngines(ctx); return true; } catch { return false; }
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// "mult" is the rev scale the page uses: 1 = idle, about 4.4 = near the top.
export function buildEngine(ctx, out, type = 'v8') {
  const cfg = ENGINES[type] || ENGINES.v8;
  const toRpm = (m) => (m <= 1 ? cfg.idleRpm * Math.max(0, m) : cfg.idleRpm + ((m - 1) / 3.4) * (cfg.maxRpm - cfg.idleRpm));

  const master = ctx.createGain();
  master.gain.value = 0;
  const load = ctx.createGain();
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.5;
  const layers = ['idle', 'high'].map(() => {
    const src = ctx.createBufferSource();
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g).connect(tone);
    return { src, g };
  });
  tone.connect(load).connect(master).connect(out);

  let rpm = cfg.idleRpm, target = cfg.idleRpm, tc = 0.2;
  let thr = 0, thrTarget = 0, thrTc = 0.05;
  let timer = null, last = 0, started = false;

  function apply() {
    const now = ctx.currentTime;
    const dt = Math.max(0, now - last);
    last = now;
    rpm += (target - rpm) * (1 - Math.exp(-dt / Math.max(tc, 0.01)));
    thr += (thrTarget - thr) * (1 - Math.exp(-dt / Math.max(thrTc, 0.01)));
    // Blend from the idle recording to the held-rev recording as revs climb.
    const lo = cfg.idleRpm * 1.2, hi = cfg.highRpm * 0.85;
    let x = clamp((rpm - lo) / (hi - lo), 0, 1);
    x = x * x * (3 - 2 * x);
    const [idle, high] = layers;
    idle.src.playbackRate.setTargetAtTime(clamp(rpm / cfg.idleRpm, 0.3, 2.2), now, 0.03);
    high.src.playbackRate.setTargetAtTime(clamp(rpm / cfg.highRpm, 0.4, 1.8), now, 0.03);
    idle.g.gain.setTargetAtTime(Math.cos((x * Math.PI) / 2), now, 0.04);
    high.g.gain.setTargetAtTime(Math.sin((x * Math.PI) / 2), now, 0.04);
    // Throttle: open and loud on the gas, muffled and softer when coasting.
    tone.frequency.setTargetAtTime(1500 + 10000 * thr, now, 0.05);
    load.gain.setTargetAtTime(0.65 + 0.35 * thr, now, 0.05);
  }

  const toTime = (t) => Math.max(0, t - ctx.currentTime);
  return {
    cfg, master, toRpm,
    async start() {
      const [bi, bh] = await Promise.all([buffer(ctx, cfg.idle), buffer(ctx, cfg.high)]);
      layers[0].src.buffer = bi;
      layers[1].src.buffer = bh;
      // Start each loop at a random point so repeats don't line up.
      layers.forEach((l) => l.src.start(ctx.currentTime, Math.random() * l.src.buffer.duration));
      started = true;
      last = ctx.currentTime;
      apply();
      timer = setInterval(apply, 30);
    },
    stop(t) {
      setTimeout(() => {
        clearInterval(timer);
        if (started) layers.forEach((l) => { try { l.src.stop(); } catch {} });
        master.disconnect();
      }, toTime(t) * 1000 + 100);
    },
    set(m) { rpm = target = toRpm(m); },
    ramp(m, t) { target = toRpm(m); tc = Math.max(0.05, toTime(t) / 3); },
    glide(m, _t, k) { target = toRpm(m); tc = k; },
    throttle(v, _t, k = 0.05) { thrTarget = clamp(v, 0, 1); thrTc = k; },
    throttleAt(v, t, k = 0.05) { setTimeout(() => { thrTarget = clamp(v, 0, 1); thrTc = k; }, toTime(t) * 1000); },
    ignition() {},
  };
}

// Credits for the recordings used.
export const CREDITS = [{"user": "Henaway", "title": "Big Block V8 Rev.mp3", "url": "https://freesound.org/s/127980/"}, {"user": "inspire153", "title": "1978 Cadillac Eldorado Biarritz – Engine Start, Exhaust Idle, Revving and Shutdown", "url": "https://freesound.org/s/873856/"}, {"user": "holderall", "title": "Open header V8 cars idling and revving", "url": "https://freesound.org/s/432508/"}, {"user": "Gx3Gary", "title": "CarRumble1.wav", "url": "https://freesound.org/s/133831/"}, {"user": "richwise", "title": "Supercar rev", "url": "https://freesound.org/s/478756/"}, {"user": "JaimeLopes", "title": "Lambo Start Up Sound", "url": "https://freesound.org/s/564373/"}, {"user": "myeclecticself", "title": "Car Engine: Maserati GranTurismo Switch to Sport Mode and Launch", "url": "https://freesound.org/s/585215/"}, {"user": "ulose2piranha", "title": "WRX - Exhaust sounds", "url": "https://freesound.org/s/273334/"}, {"user": "editboy23", "title": "Import car revs on Chassis Dyno with Turbo.wav", "url": "https://freesound.org/s/496171/"}, {"user": "golovlev.sound", "title": "motorcycle, bmw, engine rev, underground, garage.wav", "url": "https://freesound.org/s/632218/"}, {"user": "canucklovingbrit", "title": "Truck-Diesel 10dodge start.mp3", "url": "https://freesound.org/s/478133/"}, {"user": "canucklovingbrit", "title": "Truck-Diesel 10dodge rev.mp3", "url": "https://freesound.org/s/478134/"}, {"user": "marcelweiss", "title": "S63 AMG V8 Engine Revs", "url": "https://freesound.org/s/505321/"}];
