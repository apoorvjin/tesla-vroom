import { SOUNDS, buildEngine, loadEngines, enginesReady } from './sounds.js';
import { initRooms } from './rooms.js';
import { initTour } from './tour.js';
import { showMap } from './convoy.js';
import { watchLocation } from './geo.js';
import { initDash } from './dash.js';

const ICONS = {
  engine: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M8 5.5l-1-1.5M16 5.5l1-1.5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  spark: '<path d="M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19"/>',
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
    loadEngines(ctx);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const volume = document.getElementById('volume');
let ducked = false;
const setVolume = () => master && master.gain.setTargetAtTime(Number(volume.value) * (ducked ? 0.2 : 1), ctx.currentTime, 0.05);
volume.addEventListener('input', setVolume);
// Rooms ask for the engine sounds to dip while someone is talking.
window.addEventListener('vroom-duck', (e) => { ducked = !!e.detail; setVolume(); });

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
  await enginesReady(c);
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
      <div class="badge">Drive engine</div>
      <div class="ico">${svg(s.id === 'hyper' ? ICONS.bolt : s.id === 'scifi' ? ICONS.spark : ICONS.engine)}</div>
      <div><div class="name">${s.name}</div><div class="meta">${s.dur.toFixed(1)} s</div></div>
      <div class="prog"></div>`;
    el.addEventListener('click', (e) => {
      selectEngine(s);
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
// The tile you tap last is the engine the Rev Pad and Drive Sync use.
let engineTile = SOUNDS.find((x) => x.id === localStorage.getItem('vroom:engine')) || SOUNDS[0];
let engineType = engineTile.engine;
function showEngine() {
  document.querySelectorAll('.engname').forEach((el) => (el.textContent = engineTile.name));
  grid.querySelectorAll('.tile').forEach((el) => el.classList.toggle('selected', el.dataset.id === engineTile.id));
}
function selectEngine(s) {
  if (!s.engine || s.id === engineTile.id) return;
  const changed = s.engine !== engineType;
  engineTile = s;
  engineType = s.engine;
  localStorage.setItem('vroom:engine', s.id);
  showEngine();
  if (!changed) return;
  if (engine) { toggleEngine(); toggleEngine(); }
  if (drive) { stopDrive(); startDrive(); }
}
const revBtn = document.getElementById('rev');
const needle = document.getElementById('needle');
const ign = document.getElementById('ignition');
async function toggleEngine() {
  const c = audio();
  if (!engine && drive) stopDrive();
  if (engine) {
    const e = engine;
    e.master.gain.setTargetAtTime(0, c.currentTime, 0.15);
    e.stop(c.currentTime + 1);
    engine = null;
    clearInterval(sim.timer);
    sim.pedal = 0; sim.pressing = false;
    ign.textContent = 'Start engine';
    revBtn.classList.remove('on');
    needle.style.transform = 'rotate(140deg)';
    revFill.style.height = '0';
    revLabel.textContent = 'PRESS';
    return;
  }
  await enginesReady(c);
  if (engine) return;
  engine = buildEngine(c, master, engineType);
  const t = c.currentTime;
  sim.mult = 2.2; // start-up flare, then it settles to idle on its own
  engine.set(2.2, t);
  engine.master.gain.setValueAtTime(0.0001, t);
  engine.master.gain.linearRampToValueAtTime(0.8, t + 0.15);
  engine.start(t);
  clearInterval(sim.timer);
  sim.timer = setInterval(simTick, 30);
  ign.textContent = 'Stop engine';
  revBtn.classList.add('on');
}
ign.addEventListener('click', toggleEngine);
// Pedal-style control: finger height on the dial = how far the throttle is pressed.
// A small engine simulation turns that into revs: they climb faster the harder you press,
// fall back with inertia when you lift, and bounce off a rev limiter when held flat out.
const revFill = document.getElementById('revFill');
const revLabel = document.getElementById('revLabel');
const LIMIT = 4.4, TOP = 4.6;
const sim = { mult: 1, pedal: 0, pressing: false, cut: 0, timer: null };
function pedalFromY(y) {
  const r = revBtn.getBoundingClientRect();
  const p = (r.bottom - y) / r.height;
  return Math.max(0.1, Math.min(1, (p - 0.08) / 0.8));
}
function simTick() {
  if (!engine) return;
  const dt = 0.03;
  const ev = engineType === 'ev';
  const target = 1 + sim.pedal * (TOP - 1);
  const tc = target > sim.mult ? 0.16 + 0.3 * (1 - sim.pedal) : 0.55;
  sim.mult += (target - sim.mult) * (1 - Math.exp(-dt / tc));
  let thr = sim.pedal;
  if (!ev && sim.mult >= LIMIT && sim.cut <= 0) sim.cut = 0.07; // hit the limiter: cut fuel briefly
  if (sim.cut > 0) { sim.cut -= dt; thr = 0; sim.mult -= 3.5 * dt; }
  if (ev) sim.mult = Math.min(sim.mult, LIMIT);
  if (!sim.pressing && sim.mult < 1.3) thr = 0.05; // settle back to idle
  const t = audio().currentTime;
  engine.glide(sim.mult, t, 0.04);
  engine.throttle(thr, t, 0.03);
  needle.style.transform = `rotate(${160 + ((sim.mult - 1) / (TOP - 1)) * 170}deg)`;
  revFill.style.height = Math.round(sim.pedal * 100) + '%';
  revLabel.textContent = sim.pressing ? Math.round(sim.pedal * 100) + '%' : 'PRESS';
}
async function pedalDown(e) {
  revBtn.setPointerCapture(e.pointerId);
  sim.pressing = true;
  sim.pedal = pedalFromY(e.clientY);
  if (!engine) await toggleEngine();
}
revBtn.addEventListener('pointerdown', pedalDown);
revBtn.addEventListener('pointermove', (e) => { if (sim.pressing) sim.pedal = pedalFromY(e.clientY); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => revBtn.addEventListener(ev, () => { sim.pressing = false; sim.pedal = 0; }));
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
    drive.watch = watchLocation(onFix, (msg, state, detail) => {
      $('driveRetry').hidden = !(state === 'retry' || state === 'denied');
      if (state === 'ok') { if (/location|GPS/i.test($('dStatus').textContent)) status(''); return; }
      status(msg + (detail ? ` (${detail})` : ''));
    }, { timeout: 15000 });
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
  d.watch?.stop?.();
  $('driveRetry').hidden = true;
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
$('driveRetry').addEventListener('click', () => drive?.watch?.retry?.());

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

  window.dispatchEvent(new CustomEvent('vroom-speed', { detail: d.speed }));
  $('dSpeed').textContent = Math.round(units === 'mph' ? d.speed / 1.609 : d.speed);
  $('dGear').textContent = d.speed === 0 ? 'N' : String(g + 1);
  $('dRpm').textContent = Math.round(d.eng.toRpm(rpm) / 100) * 100;
  $('dVol').style.width = Math.round((vol / 0.85) * 100) + '%';
}

// ---------- navigation: one view at a time ----------
const VIEWS = ['drive', 'rev', 'dash', 'sounds', 'rooms', 'map'];
let view = 'drive';
let unread = 0;
function show(v) {
  if (!VIEWS.includes(v)) v = 'drive';
  view = v;
  document.querySelectorAll('.view').forEach((el) => (el.hidden = el.dataset.view !== v));
  document.querySelectorAll('.ri[data-view]').forEach((b) => {
    b.classList.toggle('on', b.dataset.view === v);
    b.setAttribute('aria-current', b.dataset.view === v ? 'page' : 'false');
  });
  if (v === 'rooms') setUnread(0);
  if (v === 'map') showMap();
  try { localStorage.setItem('vroom:view', v); } catch {}
}
function setUnread(n) {
  unread = n;
  const el = $('unread');
  el.hidden = !n;
  el.textContent = n > 9 ? '9+' : n;
}
document.querySelectorAll('.ri[data-view]').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
window.addEventListener('vroom-msg', () => { if (view !== 'rooms') setUnread(unread + 1); });
// While in a room: a green dot on Rooms and a talk button in the rail on every screen.
window.addEventListener('vroom-room', (e) => {
  $('roomDot').hidden = !e.detail;
  $('pttRail').hidden = !e.detail;
  if (!e.detail) setUnread(0);
});

// ---------- theme: Auto (dark 7 pm to 7 am), Light, Dark ----------
const THEMES = ['auto', 'light', 'dark'];
let themeMode = localStorage.getItem('vroom:theme') || 'auto';
function applyTheme() {
  const h = new Date().getHours();
  const t = themeMode === 'auto' ? (h >= 19 || h < 7 ? 'dark' : 'light') : themeMode;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#0f1115' : '#f3f4f6';
  $('themeName').textContent = themeMode[0].toUpperCase() + themeMode.slice(1);
}
$('theme').addEventListener('click', () => {
  themeMode = THEMES[(THEMES.indexOf(themeMode) + 1) % THEMES.length];
  localStorage.setItem('vroom:theme', themeMode);
  applyTheme();
});
setInterval(applyTheme, 60000);
applyTheme();

renderGrid();
showEngine();
initDash(show);
initRooms();
show(new URLSearchParams(location.search).get('room') ? 'rooms' : localStorage.getItem('vroom:view'));
initTour(show);
// "Location not working?" tip on the Drive and Map screens; it opens by itself when location is blocked.
document.querySelectorAll('.loctip-slot').forEach((el) => el.appendChild($('locTip').content.cloneNode(true)));
window.addEventListener('vroom-loc-blocked', () => document.querySelectorAll('.loctip').forEach((d) => (d.open = true)));
