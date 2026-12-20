// Convoy map: cars in a room can share their location; everyone sees the group on a live map,
// how far they are from the leader (the car that has been in the room longest), and who has stopped.
// Locations go out over the room connection only; they are never stored.

import { watchLocation, permissionState } from './geo.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEND_EVERY = 3000;   // ms between location updates while moving
const KEEPALIVE = 15000;   // ms between updates while standing still
const STALE = 60000;       // ms without an update before a car shows "no signal"

let api = null;
const cars = new Map();    // id -> { lat, lon, spd, hdg, at }
let watch = null, lastSent = null, lastSentAt = 0;
let accCircle = null;
let map = null, tiles = null, markers = new Map(), follow = true, leafletP = null;

const units = () => (localStorage.getItem('vroom:units') === 'mph' ? 'mph' : 'kmh');
const fmtSpeed = (ms) => (units() === 'mph' ? Math.round(ms * 2.23694) + ' mph' : Math.round(ms * 3.6) + ' km/h');
function fmtDist(m) {
  if (units() === 'mph') { const mi = m / 1609.34; return mi < 0.2 ? Math.round(m * 3.28084 / 10) * 10 + ' ft' : mi.toFixed(mi < 10 ? 1 : 0) + ' mi'; }
  return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km';
}
function distM(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- sharing my location ----------
function startSharing() {
  if (watch != null) return;
  note('Finding your location…');
  watch = watchLocation(onFix, (msg, state, detail) => {
    note(msg, detail);
    $('locRetry').hidden = !(state === 'retry' || state === 'denied');
  });
}
function stopSharing(tell = true) {
  watch?.stop();
  watch = null;
  lastSent = null;
  cars.delete(api.me.id);
  if (tell && api.room()) api.send({ kind: 'locoff' });
  localStorage.setItem('vroom:shareLoc', '0');
  note('');
  render();
}
function onFix(p) {
  const c = p.coords;
  const fix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy || 0, spd: c.speed != null && c.speed >= 0 ? c.speed : null, hdg: c.heading != null && !isNaN(c.heading) ? c.heading : null, at: Date.now() };
  const prev = cars.get(api.me.id);
  // Accuracy: ignore a rough fix (cell tower or Wi-Fi guess) while a recent good GPS fix exists.
  if (prev && fix.acc > 150 && prev.acc < fix.acc / 2 && fix.at - prev.at < 20000) { note(`Weak GPS signal (±${Math.round(fix.acc)} m)`); return; }
  // Parked: GPS wanders a few metres; hold the pin still unless it really moved.
  if (prev && (fix.spd ?? 0) < 1 && distM(prev, fix) < Math.max(8, Math.min(fix.acc, prev.acc) * 0.6)) {
    fix.lat = prev.lat; fix.lon = prev.lon;
  }
  // Without a speed reading, estimate it from the last fix.
  if (fix.spd == null && prev) { const dt = (fix.at - prev.at) / 1000; if (dt > 0.5) fix.spd = distM(prev, fix) / dt; }
  cars.set(api.me.id, fix);
  note('');
  const now = Date.now();
  const moved = !lastSent || distM(lastSent, fix) > 20;
  if ((moved && now - lastSentAt > SEND_EVERY) || now - lastSentAt > KEEPALIVE) sendLoc(fix);
  render();
}
function sendLoc(fix) {
  lastSent = fix; lastSentAt = Date.now();
  if (!api.room()) return;
  api.send({ kind: 'loc', acc: Math.round(fix.acc), lat: +fix.lat.toFixed(6), lon: +fix.lon.toFixed(6), spd: fix.spd == null ? null : +fix.spd.toFixed(1), hdg: fix.hdg == null ? null : Math.round(fix.hdg) });
}
function note(t, detail = '') { $('mapNote').textContent = t; $('mapDetail').textContent = detail; if (!t) $('locRetry').hidden = true; }

// ---------- map ----------
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletP) return leafletP;
  leafletP = new Promise((res, rej) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = '/vendor/leaflet/leaflet.js';
    s.onload = res; s.onerror = () => { leafletP = null; rej(new Error('Map failed to load')); };
    document.head.appendChild(s);
  });
  return leafletP;
}
// Map images: OpenStreetMap's standard map (free, no key; credit shown on the map).
// Dark mode darkens it with a CSS filter on the tile layer.
async function ensureMap() {
  try { await loadLeaflet(); } catch { note('The map could not load. Check the internet connection.'); return; }
  if (!map) {
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView([20, 0], 2);
    tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on('dragstart zoomstart', (e) => { if (e.originalEvent || e.type === 'dragstart') follow = false; });
  }
  map.invalidateSize();
  render();
}
export function fitAll() {
  follow = true;
  render(true);
}

function leaderId() { return api.members()[0]?.id; }

function render(forceFit = false) {
  const inRoom = !!api.room();
  const members = inRoom ? api.members() : (cars.has(api.me.id) || watch != null ? [{ id: api.me.id, name: api.me.name, color: api.me.color }] : []);
  const ids = new Set(members.map((p) => p.id));
  for (const id of cars.keys()) if (!ids.has(id) && id !== api.me.id) cars.delete(id);
  const lead = leaderId();
  const mine = cars.get(api.me.id);
  const now = Date.now();

  // Headline: where am I relative to the leader?
  const leadCar = cars.get(lead);
  let head = '';
  if (!members.length) head = '';
  else if (lead === api.me.id) head = members.length > 1 ? 'You are leading' : '';
  else if (mine && leadCar) head = `You are ${fmtDist(distM(mine, leadCar))} from the leader`;
  $('convoyHead').textContent = head || 'See your group on the road';
  $('mapHint').textContent = !inRoom
    ? 'Create or join a room (Rooms in the menu) to see the other cars here. Everyone who turns on Share my location shows up.'
    : members.length < 2 ? 'Invite other cars from the Rooms screen. They show up once they share their location.'
    : watch == null ? 'Turn on Share my location so the others can see you too.' : '';

  // Car list.
  $('cars').innerHTML = members.map((p) => {
    const c = cars.get(p.id);
    const you = p.id === api.me.id;
    let stat = 'Not sharing location';
    if (c) {
      const stale = now - c.at > STALE;
      stat = stale ? 'No signal' : c.spd != null && c.spd < 1.4 ? 'Stopped' : c.spd != null ? fmtSpeed(c.spd) : 'Moving';
      if (c.acc) stat += ` · ±${fmtDist(c.acc)}`;
      if (!you && mine) stat += ' · ' + fmtDist(distM(mine, c)) + ' away';
    }
    return `<div class="car${c ? '' : ' off'}"><span class="a" style="--c:${p.color}">${esc((p.name || '?')[0].toUpperCase())}</span>
      <div><b>${esc(you ? 'You' : p.name)}</b>${p.id === lead ? '<span class="tag">Leader</span>' : ''}<div class="muted">${esc(stat)}</div></div></div>`;
  }).join('');

  if (!map) return;
  // Markers.
  for (const [id, mk] of markers) if (!cars.has(id)) { mk.remove(); markers.delete(id); }
  const pts = [];
  // Shaded circle around my pin: where I really might be, given the GPS accuracy.
  const mine2 = cars.get(api.me.id);
  if (mine2 && mine2.acc) {
    if (!accCircle) accCircle = L.circle([mine2.lat, mine2.lon], { radius: mine2.acc, color: '#3b5bfd', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
    else accCircle.setLatLng([mine2.lat, mine2.lon]).setRadius(mine2.acc);
  } else if (accCircle) { accCircle.remove(); accCircle = null; }
  for (const [id, c] of cars) {
    const p = members.find((x) => x.id === id) || { name: 'You', color: api.me.color };
    const stale = now - c.at > STALE;
    const html = `<div class="pin${stale ? ' stale' : ''}${id === api.me.id ? ' me' : ''}" style="--c:${p.color}">${c.hdg != null && c.spd > 1.4 ? `<i style="transform:rotate(${c.hdg}deg)"></i>` : ''}<b>${esc((p.name || '?')[0].toUpperCase())}</b><span>${esc(id === api.me.id ? 'You' : p.name)}</span></div>`;
    let mk = markers.get(id);
    const icon = L.divIcon({ html, className: 'pinwrap', iconSize: [44, 44], iconAnchor: [22, 22] });
    if (!mk) { mk = L.marker([c.lat, c.lon], { icon, keyboard: false }).addTo(map); markers.set(id, mk); }
    else { mk.setLatLng([c.lat, c.lon]); mk.setIcon(icon); }
    if (id === lead) mk.setZIndexOffset(1000);
    pts.push([c.lat, c.lon]);
  }
  if ((follow || forceFit) && pts.length) {
    if (pts.length === 1) map.setView(pts[0], Math.max(map.getZoom(), 15), { animate: true });
    else map.fitBounds(pts, { padding: [60, 60], maxZoom: 16, animate: true });
  }
}

// ---------- wiring ----------
export function initConvoy(roomApi) {
  api = roomApi;
  const share = $('shareLoc');
  share.addEventListener('change', () => (share.checked ? startSharing() : stopSharing()));
  api.on('loc', (m) => { cars.set(m.from, { lat: m.lat, lon: m.lon, acc: m.acc, spd: m.spd, hdg: m.hdg, at: Date.now() }); render(); });
  api.on('locoff', (m) => { cars.delete(m.from); render(); });
  // A newcomer should see everyone straight away, not after the next update.
  api.on('hello', () => { const c = cars.get(api.me.id); if (watch != null && c) setTimeout(() => sendLoc(c), 300 + Math.random() * 700); });
  api.onMembers(() => render());
  api.onRoom((code) => {
    if (code) { follow = true; const c = cars.get(api.me.id); if (c) sendLoc(c); }
    else { for (const id of [...cars.keys()]) if (id !== api.me.id) cars.delete(id); }
    render();
  });
  share.addEventListener('change', () => localStorage.setItem('vroom:shareLoc', share.checked ? '1' : '0'));
  // Turn sharing back on after a reload only if location is already allowed; some browsers
  // refuse to ask without a tap.
  if (localStorage.getItem('vroom:shareLoc') === '1') {
    permissionState().then((st) => {
      if (st === 'granted') { share.checked = true; startSharing(); }
      else note('Tap Share my location to show your car.');
    });
  }
  $('fitAll').addEventListener('click', fitAll);
  $('locRetry').addEventListener('click', () => {
    share.checked = true;
    localStorage.setItem('vroom:shareLoc', '1');
    if (watch) watch.retry(); else startSharing();
  });
  setInterval(render, 10000);
  render();
}
export function showMap() { ensureMap(); }
