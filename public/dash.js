// Dash: a glanceable home screen for the road. Big clock, weather, speed and trip, a "Where to?"
// box, shortcuts to maps and music sites, and the room's latest messages.
// Location stays on this device, except that weather asks Open-Meteo with a position rounded to
// about 1 km. Trip numbers, places and shortcuts are kept in this browser only.

import { watchLocation, permissionState } from './geo.js';
import { sendBubble, honk } from './rooms.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const mph = () => localStorage.getItem('vroom:units') === 'mph';

// ---------- clock ----------
function clock() {
  const d = new Date();
  $('dashTime').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('dashDate').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

// ---------- speed and trip ----------
const TRIP_GAP = 4 * 3600 * 1000; // a longer break than this starts a new trip
const newTrip = () => ({ m: 0, s: 0, top: 0, seen: 0 });
let trip = load('vroom:trip', null) || newTrip();
let watch = null, last = null, speed = 0, savedAt = 0;
let moving = false, movingAt = 0;

function distM(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
function onFix(p) {
  const now = Date.now();
  const f = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy || 0, t: now };
  weather(f);
  if (f.acc > 100) return; // too rough to measure a trip with
  if (trip.seen && now - trip.seen > TRIP_GAP) { trip = newTrip(); last = null; }
  trip.seen = now;
  if (!last) last = f;
  const d = distM(last, f), dt = (now - last.t) / 1000;
  const gps = p.coords.speed;
  // Without a GPS speed, estimate it from the movement, smoothed so one jumpy fix can't set the top speed.
  speed = gps != null && gps >= 0 ? gps : dt > 0.5 ? speed * 0.6 + (d / dt) * 0.4 : speed;
  if (speed < 0.6) speed = 0;
  // Count distance only once the car has clearly moved, so parked GPS drift adds nothing.
  if (d > Math.max(12, f.acc * 0.7)) {
    if (dt > 0 && d / dt < 90) { // faster than that is a GPS jump
      trip.m += d;
      trip.s += dt;
      if (speed < 90) trip.top = Math.max(trip.top, speed);
    }
    last = f;
  } else if (dt > 20) last = { ...last, t: now }; // standing still: don't count the wait as driving
  setMoving(speed > 1.5);
  if (now - savedAt > 5000) { savedAt = now; save('vroom:trip', trip); }
  renderTrip();
}
function renderTrip() {
  const k = mph() ? 2.23694 : 3.6, u = mph() ? 'mph' : 'km/h';
  const dist = trip.m / (mph() ? 1609.34 : 1000);
  $('dashSpeed').textContent = watch ? Math.round(speed * k) : '–';
  $('dashUnit').textContent = u;
  $('tripDist').textContent = dist.toFixed(dist < 100 ? 1 : 0) + (mph() ? ' mi' : ' km');
  const min = Math.floor(trip.s / 60);
  $('tripTime').textContent = min < 60 ? min + ' min' : `${Math.floor(min / 60)} h ${min % 60} min`;
  $('tripAvg').textContent = (trip.s > 30 ? Math.round((trip.m / trip.s) * k) : 0) + ' ' + u;
  $('tripTop').textContent = Math.round(trip.top * k) + ' ' + u;
}
function startGps(tapped) {
  if (watch) return tapped && watch.retry();
  watch = watchLocation(onFix, (msg, state, detail) => {
    $('dashGpsNote').textContent = msg + (detail && state !== 'wait' ? ` (${detail})` : '');
    const stuck = state === 'retry' || state === 'denied' || state === 'none';
    $('dashGps').hidden = !stuck;
    $('dashGps').textContent = 'Try again';
    $('dashTip').hidden = !stuck;
    if (stuck) { speed = 0; setMoving(false); renderTrip(); }
  });
  $('dashGps').hidden = true;
  localStorage.setItem('vroom:dashGps', '1');
  renderTrip();
}

// No typing or editing while the car moves.
function setMoving(on) {
  if (on) movingAt = Date.now();
  if (moving === on) return;
  moving = on;
  $('destText').disabled = $('destGo').disabled = on;
  $('destText').placeholder = on ? 'Typing is off while driving' : 'Address or place';
  $('dashEdit').disabled = on;
  if (on) { setEditing(false); closeSheet(); }
}

// ---------- weather (Open-Meteo: free, no key) ----------
const WMO = [[0, 'Clear', '☀️', '🌙'], [2, 'Partly cloudy', '⛅', '☁️'], [3, 'Cloudy', '☁️'], [48, 'Fog', '🌫️'], [57, 'Drizzle', '🌦️', '🌧️'], [67, 'Rain', '🌧️'], [77, 'Snow', '❄️'], [82, 'Showers', '🌧️'], [86, 'Snow showers', '🌨️'], [99, 'Thunderstorm', '⛈️']];
let wx = null, wxAt = 0, wxPos = null, wxBusy = false;
const fahrenheit = () => (localStorage.getItem('vroom:temp') || (/-US$/i.test(navigator.language) ? 'F' : 'C')) === 'F';
async function weather(f) {
  const far = wxPos && distM(wxPos, f) > 15000;
  if (wxBusy || (wxAt && !far && Date.now() - wxAt < 20 * 60000)) return;
  wxBusy = true;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${f.lat.toFixed(2)}&longitude=${f.lon.toFixed(2)}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    wx = { t: j.current.temperature_2m, code: j.current.weather_code, day: j.current.is_day, hi: j.daily.temperature_2m_max[0], lo: j.daily.temperature_2m_min[0] };
    wxAt = Date.now();
    wxPos = f;
  } catch { wxAt = Date.now() - 18 * 60000; } // try again in about 2 minutes
  wxBusy = false;
  renderWeather();
}
function renderWeather() {
  $('dashWx').hidden = !wx;
  if (!wx) return;
  const deg = (c) => Math.round(fahrenheit() ? c * 1.8 + 32 : c) + '°';
  const w = WMO.find((x) => wx.code <= x[0]) || WMO[2];
  $('wxIcon').textContent = wx.day ? w[2] : w[3] || w[2];
  $('wxTemp').textContent = deg(wx.t) + (fahrenheit() ? 'F' : 'C');
  $('wxText').textContent = `${w[1]} · ${deg(wx.hi)} / ${deg(wx.lo)}`;
}

// ---------- where to? ----------
const NAV = {
  google: (q) => 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(q),
  waze: (q) => 'https://waze.com/ul?navigate=yes&q=' + encodeURIComponent(q),
  apple: (q) => 'https://maps.apple.com/?dirflg=d&daddr=' + encodeURIComponent(q),
};
let navApp = localStorage.getItem('vroom:nav');
if (!Object.hasOwn(NAV, navApp || '')) navApp = 'google';
let places = load('vroom:places', {});
if (!places || typeof places !== 'object') places = {};
// A new tab keeps Vroom (and the room) open behind it.
function open(url) {
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}
function renderNav() {
  document.querySelectorAll('#navApp button').forEach((b) => { b.classList.toggle('on', b.dataset.n === navApp); b.setAttribute('aria-pressed', b.dataset.n === navApp); });
  $('goHome').textContent = places.home ? (editing ? 'Edit home' : 'Home') : 'Set home';
  $('goWork').textContent = places.work ? (editing ? 'Edit work' : 'Work') : 'Set work';
}
function goPlace(key) {
  if (places[key] && !editing) return open(NAV[navApp](places[key]));
  if (moving) return;
  openSheet({ title: key === 'home' ? 'Home address' : 'Work address', value: places[key] || '', label: 'Address', onSave: ({ value }) => {
    if (value) places[key] = value; else delete places[key];
    save('vroom:places', places); renderNav();
  } });
}

// ---------- shortcuts ----------
const ICON = {
  map: '<path d="M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  charge: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
};
const DEFAULTS = [
  { name: 'Google Maps', url: 'https://www.google.com/maps', icon: 'map' },
  { name: 'Waze', url: 'https://www.waze.com/live-map', icon: 'map' },
  { name: 'Charging', url: 'https://www.plugshare.com', icon: 'charge' },
  { name: 'Spotify', url: 'https://open.spotify.com', icon: 'music' },
  { name: 'Apple Music', url: 'https://music.apple.com', icon: 'music' },
  { name: 'YouTube Music', url: 'https://music.youtube.com', icon: 'music' },
  { name: 'WhatsApp', url: 'https://web.whatsapp.com', icon: 'chat' },
];
const MAX_APPS = 12;
function cleanUrl(s) {
  s = String(s || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null; } catch { return null; }
}
let apps = load('vroom:apps', null);
apps = Array.isArray(apps) ? apps.filter((a) => a && typeof a.name === 'string' && cleanUrl(a.url)).slice(0, MAX_APPS) : DEFAULTS.slice();
let editing = false;
function setEditing(on) {
  editing = on;
  $('dashEdit').textContent = on ? 'Done' : 'Edit';
  $('dashEdit').setAttribute('aria-pressed', on);
  $('appsReset').hidden = !on;
  renderApps();
  renderNav();
}
function renderApps() {
  $('apps').innerHTML = apps.map((a, i) => {
    const inner = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[Object.hasOwn(ICON, a.icon) ? a.icon : 'link']}</svg><span>${esc(a.name)}</span>`;
    return editing
      ? `<button class="app edit" data-del="${i}" aria-label="Remove ${esc(a.name)}">${inner}<i aria-hidden="true">×</i></button>`
      : `<a class="app" href="${esc(cleanUrl(a.url))}" target="_blank" rel="noopener">${inner}</a>`;
  }).join('') + (editing && apps.length < MAX_APPS ? '<button class="app add" id="appAdd"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Add</span></button>' : '');
}

// ---------- small form sheet ----------
let sheetSave = null;
function openSheet({ title, label, value = '', name = null, onSave }) {
  $('dashSheetTitle').textContent = title;
  $('dashNameRow').hidden = name === null;
  $('dashName').value = name || '';
  $('dashValLabel').textContent = label;
  $('dashVal').value = value;
  $('dashSheetErr').textContent = '';
  sheetSave = onSave;
  $('dashSheet').hidden = false;
  (name === null ? $('dashVal') : $('dashName')).focus();
}
function closeSheet() { $('dashSheet').hidden = true; sheetSave = null; }

// ---------- room card ----------
let inRoom = false, recent = [];
function renderRoom() {
  $('dashRoomIn').hidden = !inRoom;
  $('dashRoomOut').hidden = inRoom;
  $('dashFeed').innerHTML = recent.length
    ? recent.map((m) => `<div class="dmsg"><b>${esc(m.who)}</b> ${esc(m.text)}</div>`).join('')
    : '<p class="muted">No messages yet.</p>';
}

export function initDash(show) {
  clock(); setInterval(clock, 1000);
  renderTrip(); renderNav(); renderApps(); renderRoom();
  document.querySelectorAll('#units button').forEach((b) => b.addEventListener('click', () => setTimeout(renderTrip)));

  $('dashGps').addEventListener('click', () => startGps(true));
  if (localStorage.getItem('vroom:dashGps') === '1') permissionState().then((s) => { if (s === 'granted') startGps(false); });
  $('tripReset').addEventListener('click', () => { trip = newTrip(); last = null; save('vroom:trip', trip); renderTrip(); });
  window.addEventListener('pagehide', () => { if (trip.seen) save('vroom:trip', trip); });
  // Drive Sync also knows the speed; fixes can stop in a tunnel, so forget "moving" after a while.
  window.addEventListener('vroom-speed', (e) => { if (e.detail > 5) setMoving(true); });
  setInterval(() => {
    if (moving && Date.now() - movingAt > 8000) { speed = 0; setMoving(false); renderTrip(); }
  }, 2000);
  $('dashWx').addEventListener('click', () => { localStorage.setItem('vroom:temp', fahrenheit() ? 'C' : 'F'); renderWeather(); });

  $('navApp').addEventListener('click', (e) => { const n = e.target.dataset.n; if (n) { navApp = n; localStorage.setItem('vroom:nav', n); renderNav(); } });
  $('destForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('destText').value.trim();
    if (q && !moving) open(NAV[navApp](q));
  });
  $('goHome').addEventListener('click', () => goPlace('home'));
  $('goWork').addEventListener('click', () => goPlace('work'));

  $('dashEdit').addEventListener('click', () => setEditing(!editing));
  $('appsReset').addEventListener('click', () => { apps = DEFAULTS.slice(); save('vroom:apps', apps); renderApps(); });
  $('apps').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (del) { apps.splice(+del.dataset.del, 1); save('vroom:apps', apps); renderApps(); return; }
    if (e.target.closest('#appAdd')) openSheet({ title: 'Add a shortcut', label: 'Web address', name: '', onSave: ({ name, value }) => {
      const url = cleanUrl(value);
      if (!url) return 'That doesn\'t look like a web address. Try something like example.com.';
      apps.push({ name: name || new URL(url).hostname.replace(/^www\./, ''), url, icon: 'link' });
      save('vroom:apps', apps); renderApps();
    } });
  });
  $('dashSheetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = sheetSave?.({ name: $('dashName').value.trim(), value: $('dashVal').value.trim() });
    if (err) $('dashSheetErr').textContent = err; else closeSheet();
  });
  $('dashSheetCancel').addEventListener('click', closeSheet);
  $('dashSheet').addEventListener('click', (e) => { if (e.target === $('dashSheet')) closeSheet(); });

  window.addEventListener('vroom-room', (e) => { inRoom = !!e.detail; if (!inRoom) recent = []; renderRoom(); });
  window.addEventListener('vroom-feed', (e) => { recent = e.detail; renderRoom(); });
  $('dashBubbles').addEventListener('click', (e) => { const b = e.target.closest('.bubble'); if (b) sendBubble(b.textContent); });
  $('dashHorn').addEventListener('click', honk);
  $('dashRoomOpen').addEventListener('click', () => show('rooms'));
  $('dashRoomJoin').addEventListener('click', () => show('rooms'));
}
