import { SOUNDS, buildEngine, loadEngines, enginesReady, CREDITS } from './sounds.js';

const ICONS = {
  engine: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M8 5.5l-1-1.5M16 5.5l1-1.5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
};
const svg = (paths) => `<svg viewBox="0 0 24 24">${paths}</svg>`;

// ---------- audio graph ----------
let ctx, master;
function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = Number(volume.value);
    master.connect(comp).connect(ctx.destination);
    // Fetch the recordings in the background as soon as audio is allowed.
    loadEngines(ctx).catch(() => {});
    SOUNDS.forEach((snd) => snd.load(ctx).catch(() => {}));
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const volume = document.getElementById('volume');
volume.addEventListener('input', () => master && master.gain.setTargetAtTime(Number(volume.value), ctx.currentTime, 0.02));

let looping = false;
const loopBtn = document.getElementById('loop');
loopBtn.addEventListener('click', () => {
  looping = !looping;
  loopBtn.setAttribute('aria-pressed', looping);
});

const voices = new Map(); // sound id -> { gain, timer }
function stopVoice(id) {
  const v = voices.get(id);
  if (!v) return;
  clearTimeout(v.timer);
  v.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  setTimeout(() => v.gain.disconnect(), 300);
  voices.delete(id);
  setPlaying(id, false);
}
async function play(sound) {
  const c = audio();
  if (voices.has(sound.id)) return stopVoice(sound.id); // tap again to stop
  setPlaying(sound.id, true, false);
  try { await sound.load(c); } catch { setPlaying(sound.id, false); return; }
  if (voices.has(sound.id)) return;
  const g = c.createGain();
  g.connect(master);
  const run = () => {
    sound.play(c, g, c.currentTime + 0.02);
    setPlaying(sound.id, true, true);
    v.timer = setTimeout(() => (looping ? run() : stopVoice(sound.id)), sound.dur * 1000 + 60);
  };
  const v = { gain: g, timer: 0 };
  voices.set(sound.id, v);
  run();
}
document.getElementById('stop').addEventListener('click', () => {
  [...voices.keys()].forEach(stopVoice);
  if (engine) toggleEngine();
  if (drive) stopDrive();
});

// ---------- grid ----------
const grid = document.getElementById('grid');
function renderGrid() {
  grid.innerHTML = '';
  SOUNDS.forEach((s) => {
    const el = document.createElement('div');
    el.className = 'tile' + (voices.has(s.id) ? ' playing' : '');
    el.dataset.id = s.id;
    el.style.setProperty('--dur', s.dur + 's');
    el.setAttribute('role', 'button');
    el.innerHTML = `
      <div class="ico">${svg(ICONS.engine)}</div>
      <div><div class="name">${s.name}</div><div class="meta">${s.dur.toFixed(1)} s</div></div>
      <div class="prog"></div>`;
    el.addEventListener('click', (e) => {
      play(s);
    });
    grid.appendChild(el);
  });
}
function setPlaying(id, on, restart) {
  const el = grid.querySelector(`[data-id="${id}"]`);
  if (!el) return;
  el.classList.remove('playing');
  if (on) { if (restart) void el.offsetWidth; el.classList.add('playing'); }
}

// ---------- Rev pad ----------
let engine = null;
let engineType = 'v8';
const revBtn = document.getElementById('rev');
const needle = document.getElementById('needle');
const ign = document.getElementById('ignition');
document.querySelectorAll('#revType button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#revType button').forEach((x) => x.classList.toggle('on', x === b));
  engineType = b.dataset.engine;
  if (engine) { toggleEngine(); toggleEngine(); }
  if (drive) { stopDrive(); startDrive(); }
}));
async function toggleEngine() {
  const c = audio();
  if (!engine && drive) stopDrive();
  if (engine) {
    const e = engine;
    e.master.gain.setTargetAtTime(0, c.currentTime, 0.15);
    e.stop(c.currentTime + 1);
    engine = null;
    ign.textContent = 'Start engine';
    revBtn.classList.remove('on');
    needle.style.transform = 'rotate(140deg)';
    return;
  }
  await enginesReady(c);
  if (engine) return;
  engine = buildEngine(c, master, engineType);
  const t = c.currentTime;
  engine.set(2.2, t);
  engine.ramp(1, t + 0.8);
  engine.master.gain.setValueAtTime(0.0001, t);
  engine.master.gain.linearRampToValueAtTime(0.8, t + 0.15);
  engine.throttleAt(0.6, t, 0.02);
  engine.throttleAt(0.05, t + 0.35, 0.1);
  engine.start(t);
  ign.textContent = 'Stop engine';
  revBtn.classList.add('on');
  needle.style.transform = 'rotate(160deg)';
}
ign.addEventListener('click', toggleEngine);
async function rev(on) {
  if (!engine) { if (!on) return; await toggleEngine(); }
  if (!engine) return;
  const c = audio();
  engine.glide(on ? 4.2 : 1, c.currentTime, on ? 0.45 : 0.3);
  engine.throttle(on ? 1 : 0, c.currentTime, on ? 0.03 : 0.02);
  if (!on) engine.throttleAt(0.05, c.currentTime + 1.2, 0.2);
  needle.style.transition = on ? 'transform 1.2s ease-out' : 'transform .6s ease-in';
  needle.style.transform = on ? 'rotate(330deg)' : 'rotate(160deg)';
}
revBtn.addEventListener('pointerdown', (e) => { revBtn.setPointerCapture(e.pointerId); rev(true); });
['pointerup', 'pointercancel'].forEach((ev) => revBtn.addEventListener(ev, () => rev(false)));
revBtn.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- Drive Sync: engine follows real speed ----------
// Speed comes from GPS (about one update per second). A 10 Hz loop smooths it,
// predicts between fixes, works out acceleration, and maps that to a gear, rpm and volume.
const GEARS = [0, 25, 45, 70, 100, 135, Infinity]; // km/h shift points
let drive = null;
let units = localStorage.getItem('vroom:units') || 'kmh';
const $ = (id) => document.getElementById(id);
const driveBtn = $('driveBtn');
const simOn = $('simOn');
const simSpeed = $('simSpeed');
const status = (msg) => ($('dStatus').textContent = msg);

function setUnits(u) {
  units = u;
  localStorage.setItem('vroom:units', u);
  document.querySelectorAll('#units button').forEach((b) => b.classList.toggle('on', b.dataset.u === u));
  $('dUnit').textContent = u === 'mph' ? 'mph' : 'km/h';
  simSpeed.max = u === 'mph' ? 110 : 180;
}
document.querySelectorAll('#units button').forEach((b) => b.addEventListener('click', () => setUnits(b.dataset.u)));
setUnits(units);
simOn.addEventListener('change', () => {
  simSpeed.disabled = !simOn.checked;
  if (drive) { stopDrive(); startDrive(); }
});

function distM(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function startDrive() {
  if (engine) toggleEngine();
  const c = audio();
  await enginesReady(c);
  if (drive) return;
  const eng = buildEngine(c, master, engineType);
  eng.set(1, c.currentTime);
  eng.master.gain.setValueAtTime(0.0001, c.currentTime);
  eng.master.gain.linearRampToValueAtTime(0.2, c.currentTime + 0.4);
  eng.throttle(0.05, c.currentTime);
  eng.start(c.currentTime);
  drive = { eng, fix: null, fixAcc: 0, speed: 0, acc: 0, watch: null, timer: null, lock: null };

  if (simOn.checked) {
    status('Test mode: drag the slider to change speed.');
  } else if (!navigator.geolocation) {
    status('This browser cannot read location. Turn on Test mode to try it out.');
  } else {
    status('Waiting for GPS…');
    drive.watch = navigator.geolocation.watchPosition(onFix, (e) => {
      status(e.code === 1
        ? 'Location access was blocked. Allow location for this site in the browser settings, or turn on Test mode.'
        : 'No GPS signal yet (' + e.message + '). Still trying…');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  }
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => drive && (drive.lock = l)).catch(() => {});
  drive.timer = setInterval(tick, 100);
  driveBtn.textContent = 'Stop Drive Sync';
  driveBtn.classList.add('on');
}

function stopDrive() {
  const c = audio();
  const d = drive;
  drive = null;
  clearInterval(d.timer);
  if (d.watch != null) navigator.geolocation.clearWatch(d.watch);
  if (d.lock) d.lock.release().catch(() => {});
  d.eng.master.gain.setTargetAtTime(0, c.currentTime, 0.2);
  d.eng.stop(c.currentTime + 1.5);
  driveBtn.textContent = 'Start Drive Sync';
  driveBtn.classList.remove('on');
  ['dSpeed', 'dRpm'].forEach((id) => ($(id).textContent = '0'));
  $('dGear').textContent = 'N';
  $('dVol').style.width = '0';
  status('');
}
driveBtn.addEventListener('click', () => (drive ? stopDrive() : startDrive()));

function onFix(p) {
  if (!drive) return;
  const now = p.timestamp || Date.now();
  const pos = { lat: p.coords.latitude, lon: p.coords.longitude, t: now };
  const prev = drive.fix;
  let kmh = p.coords.speed;
  if (kmh == null || Number.isNaN(kmh)) {
    kmh = prev && now > prev.t ? (distM(prev, pos) / ((now - prev.t) / 1000)) : 0;
  }
  kmh = kmh * 3.6;
  if (kmh < 1.5) kmh = 0; // GPS jitter while standing still
  if (prev) {
    const dt = Math.max(0.2, (now - prev.t) / 1000);
    drive.fixAcc = Math.max(-15, Math.min(15, (kmh - prev.kmh) / dt)); // km/h per second
  }
  drive.fix = { ...pos, kmh, at: performance.now() };
  status('GPS locked. Accuracy about ' + Math.round(p.coords.accuracy) + ' m.');
}

function tick() {
  const d = drive;
  const c = audio();
  // 1. The speed we're aiming for.
  let target = 0;
  if (simOn.checked) {
    target = Number(simSpeed.value) * (units === 'mph' ? 1.609 : 1);
  } else if (d.fix) {
    const since = Math.min(1, (performance.now() - d.fix.at) / 1000);
    target = Math.max(0, d.fix.kmh + d.fixAcc * since * 0.7); // predict between GPS fixes
  }
  // 2. Smooth it and work out acceleration.
  const before = d.speed;
  d.speed += (target - d.speed) * 0.25;
  if (d.speed < 0.3) d.speed = 0;
  const a = (d.speed - before) / 0.1;
  d.acc = d.acc * 0.8 + a * 0.2;

  // 3. Gear and rpm (1 = idle, about 4.4 = redline).
  const throttle = Math.max(0, Math.min(1, d.acc / 8));
  const lift = Math.max(0, Math.min(1, -d.acc / 8));
  // Shift points: upshift at the normal speeds, but hold gears longer while slowing down.
  const k = lift > 0.1 ? 0.7 : 1;
  let g = 0;
  while (d.speed >= GEARS[g + 1] * k) g++;
  const lo = GEARS[g] * k, hi = Math.min(GEARS[g + 1] * k, 200);
  const f = Math.min(1, (d.speed - lo) / (hi - lo));
  let rpm = d.speed === 0 ? 1 : (g === 0 ? 1 + 3 * f : 1.8 + 2.3 * f);
  rpm += throttle * 0.5 - lift * 0.15;

  // 4. Volume: louder when accelerating, quieter when coasting or braking.
  const vol = Math.min(0.85, 0.12 + 0.18 * Math.min(1, d.speed / 120) + 0.55 * throttle) * (1 - 0.5 * lift);

  const t = c.currentTime;
  d.eng.glide(rpm, t, 0.12);
  // Throttle drives the engine's character: harder and rougher when accelerating, pops on lift-off.
  d.eng.throttle(lift > 0.15 ? 0 : d.speed === 0 ? 0.05 : 0.15 + 0.85 * throttle, t, 0.08);
  d.eng.master.gain.cancelScheduledValues(t);
  d.eng.master.gain.setTargetAtTime(vol, t, 0.12);

  $('dSpeed').textContent = Math.round(units === 'mph' ? d.speed / 1.609 : d.speed);
  $('dGear').textContent = d.speed === 0 ? 'N' : String(g + 1);
  $('dRpm').textContent = Math.round(d.eng.toRpm(rpm) / 100) * 100;
  $('dVol').style.width = Math.round((vol / 0.85) * 100) + '%';
}

renderGrid();

const credits = document.getElementById('credits');
credits.innerHTML = 'Engine recordings: public-domain (CC0) sounds from Freesound.org by ' +
  [...new Set(CREDITS.map((c) => c.user))].map((u) => {
    const c = CREDITS.find((x) => x.user === u);
    return `<a href="${c.url}" target="_blank" rel="noopener">${u}</a>`;
  }).join(', ') + '. Thank you!';
