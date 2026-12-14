import { SOUNDS, CATEGORIES, buildEngine } from './sounds.js';

const ICONS = {
  engine: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M8 5.5l-1-1.5M16 5.5l1-1.5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  horn: '<path d="M3 10v4h4l8 5V5L7 10z"/><path d="M18 8a5 5 0 010 8"/>',
  flag: '<path d="M5 21V4h12l-2 4 2 4H5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 21h4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h4a1.5 1.5 0 010 3h-3a1.5 1.5 0 000 3h4"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  rocket: '<path d="M12 2c3 3 4 7 3 12H9C8 9 9 5 12 2z"/><path d="M9 14l-3 4h4M15 14l3 4h-4M11 20h2"/>',
  wind: '<path d="M3 8h11a3 3 0 10-3-3M3 12h16a3 3 0 11-3 3M3 16h8"/>',
  cloud: '<path d="M7 18h10a4 4 0 000-8 6 6 0 00-11.5 1.5A3.3 3.3 0 007 18z"/>',
  drum: '<ellipse cx="12" cy="9" rx="8" ry="3"/><path d="M4 9v7c0 1.7 3.6 3 8 3s8-1.3 8-3V9M5 3l6 5M19 3l-6 5"/>',
  hands: '<path d="M8 13V6a1.5 1.5 0 013 0v5M11 11V4.5a1.5 1.5 0 013 0V11M14 11V6a1.5 1.5 0 013 0v7a7 7 0 01-7 7 6 6 0 01-5-3l-2.5-4a1.5 1.5 0 012.5-1.6L8 13"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 9c0 6-8 11-8 11z"/>',
};
const svg = (paths) => `<svg viewBox="0 0 24 24">${paths}</svg>`;
const DL_ICON = '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>';

// ---------- audio graph ----------
let ctx, master;
function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = Number(volume.value);
    master.connect(comp).connect(ctx.destination);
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
function play(sound) {
  const c = audio();
  if (voices.has(sound.id)) return stopVoice(sound.id); // tap again to stop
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
const tabs = document.getElementById('tabs');
let favs = new Set(JSON.parse(localStorage.getItem('vroom:favs') || '[]'));
let cat = localStorage.getItem('vroom:cat') || 'all';

function renderTabs() {
  tabs.innerHTML = '';
  CATEGORIES.forEach((c) => {
    const b = document.createElement('button');
    b.textContent = c.name;
    b.className = c.id === cat ? 'on' : '';
    b.onclick = () => { cat = c.id; localStorage.setItem('vroom:cat', cat); renderTabs(); renderGrid(); };
    tabs.appendChild(b);
  });
}
function renderGrid() {
  const list = SOUNDS.filter((s) => cat === 'all' || (cat === 'fav' ? favs.has(s.id) : s.cat === cat));
  grid.innerHTML = list.length ? '' : '<div class="empty">Tap ☆ on any sound to add it here.</div>';
  list.forEach((s) => {
    const el = document.createElement('div');
    el.className = 'tile' + (voices.has(s.id) ? ' playing' : '');
    el.dataset.id = s.id;
    el.style.setProperty('--dur', s.dur + 's');
    el.setAttribute('role', 'button');
    el.innerHTML = `
      <div class="ico">${svg(ICONS[s.icon] || ICONS.star)}</div>
      <div><div class="name">${s.name}</div><div class="meta">${s.dur.toFixed(1)} s</div></div>
      <div class="acts">
        <button class="fav ${favs.has(s.id) ? 'on' : ''}" aria-label="Favorite">${favs.has(s.id) ? '★' : '☆'}</button>
        <button class="dl" aria-label="Download">${svg(DL_ICON)}</button>
      </div>
      <div class="prog"></div>`;
    el.addEventListener('click', (e) => {
      if (e.target.closest('.fav')) return toggleFav(s.id);
      if (e.target.closest('.dl')) return openDownload(s);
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
function toggleFav(id) {
  favs.has(id) ? favs.delete(id) : favs.add(id);
  localStorage.setItem('vroom:favs', JSON.stringify([...favs]));
  renderGrid();
}

// ---------- WAV export ----------
async function renderWav(sound) {
  const rate = 44100;
  const off = new OfflineAudioContext(1, Math.ceil((sound.dur + 0.25) * rate), rate);
  const g = off.createGain();
  g.connect(off.destination);
  sound.play(off, g, 0.02);
  const buf = await off.startRendering();
  const data = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const norm = peak > 0 ? 0.9 / peak : 1;
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const str = (o, s) => [...s].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + data.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i] * norm)) * 0x7fff, true);
  return new Blob([out], { type: 'audio/wav' });
}
const dialog = document.getElementById('dl');
let dlSound;
const slug = (s) => s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.wav';
function openDownload(s) {
  dlSound = s;
  document.getElementById('dlTitle').textContent = s.name;
  document.getElementById('dlName').textContent = slug(s);
  dialog.showModal();
}
dialog.addEventListener('close', async () => {
  const kind = dialog.returnValue;
  if (kind !== 'lock' && kind !== 'boombox') return;
  const blob = await renderWav(dlSound);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = kind === 'lock' ? 'LockChime.wav' : slug(dlSound);
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
});

// ---------- Rev pad ----------
let engine = null;
let base = 42;
const revBtn = document.getElementById('rev');
const needle = document.getElementById('needle');
const ign = document.getElementById('ignition');
document.querySelectorAll('#revType button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#revType button').forEach((x) => x.classList.toggle('on', x === b));
  base = Number(b.dataset.base);
  if (engine) { toggleEngine(); toggleEngine(); }
  if (drive) { stopDrive(); startDrive(); }
}));
function toggleEngine() {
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
  engine = buildEngine(c, master, base);
  const t = c.currentTime;
  engine.set(2.2, t);
  engine.ramp(1, t + 0.8);
  engine.master.gain.setValueAtTime(0.0001, t);
  engine.master.gain.linearRampToValueAtTime(0.5, t + 0.15);
  engine.start(t);
  ign.textContent = 'Stop engine';
  revBtn.classList.add('on');
  needle.style.transform = 'rotate(160deg)';
}
ign.addEventListener('click', toggleEngine);
function rev(on) {
  if (!engine) { if (!on) return; toggleEngine(); }
  const c = audio();
  engine.glide(on ? 4.2 : 1, c.currentTime, on ? 0.45 : 0.3);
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

function startDrive() {
  if (engine) toggleEngine();
  const c = audio();
  const eng = buildEngine(c, master, base);
  eng.set(1, c.currentTime);
  eng.master.gain.setValueAtTime(0.0001, c.currentTime);
  eng.master.gain.linearRampToValueAtTime(0.2, c.currentTime + 0.4);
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
  let g = 0;
  while (d.speed >= GEARS[g + 1]) g++;
  const lo = GEARS[g], hi = Math.min(GEARS[g + 1], 200);
  const f = Math.min(1, (d.speed - lo) / (hi - lo));
  const throttle = Math.max(0, Math.min(1, d.acc / 8));
  const lift = Math.max(0, Math.min(1, -d.acc / 8));
  let rpm = d.speed === 0 ? 1 : (g === 0 ? 1 + 3 * f : 1.8 + 2.3 * f);
  rpm += throttle * 0.5 - lift * 0.15;

  // 4. Volume: louder when accelerating, quieter when coasting or braking.
  const vol = Math.min(0.85, 0.12 + 0.18 * Math.min(1, d.speed / 120) + 0.55 * throttle) * (1 - 0.5 * lift);

  const t = c.currentTime;
  d.eng.glide(rpm, t, 0.12);
  d.eng.master.gain.cancelScheduledValues(t);
  d.eng.master.gain.setTargetAtTime(vol, t, 0.12);

  $('dSpeed').textContent = Math.round(units === 'mph' ? d.speed / 1.609 : d.speed);
  $('dGear').textContent = d.speed === 0 ? 'N' : String(g + 1);
  $('dRpm').textContent = Math.round(rpm * 800 / 100) * 100;
  $('dVol').style.width = Math.round((vol / 0.85) * 100) + '%';
}

renderTabs();
renderGrid();
