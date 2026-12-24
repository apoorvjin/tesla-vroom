// Car-to-car rooms: a group shares a room code; members see who's in, send quick bubbles or
// typed messages, and talk push-to-talk (voice streamed in small pieces while you hold the button,
// so others hear you almost straight away; see voice.js).
// Messages relay through Supabase Realtime (broadcast + presence). Typed messages and bubbles
// can also be kept for 24 hours (history.js); without that, a newcomer gets recent text from
// members already there. Extras: convoy map (convoy.js), live voice (live.js), QR invites (invite.js).

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { loadHistory, saveMessage } from './history.js';
import { initConvoy } from './convoy.js';
import { initLive, setTalking, liveOn, heardLive } from './live.js';
import { initInvite, openInvite } from './invite.js';
import { audio, startCapture, playChunk, playClip, secondsUntil, toB64, fromB64 } from './voice.js';

const BUBBLES = [
  'Hi everyone', 'On my way', 'Follow me', 'Pull over at next stop', 'Need to charge', 'Coffee break?',
  'OK', 'Wait for me', 'Hazard ahead', 'Police ahead', 'Slow down', 'Race you!',
];
const MAX_TEXT = 200;
const MAX_VOICE_S = 20;
const MAX_AUDIO_B64 = 220000; // old-style clips from earlier versions of the site
const MAX_CHUNK_B64 = 8000;   // one 0.4 s piece of a streamed voice message is about 4.3 KB
const HORN_GAP = 2500;        // ms between horns from one car
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I lookalikes

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- identity ----------
function loadMe() {
  // The name is remembered per device; the id is per tab, so two tabs count as two cars.
  let id = sessionStorage.getItem('vroom:id') || activeRoom()?.id;
  if (!id) id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
  sessionStorage.setItem('vroom:id', id);
  const name = (localStorage.getItem('vroom:name') || '').slice(0, 24) || 'Car ' + (100 + Math.floor(Math.random() * 900));
  localStorage.setItem('vroom:name', name);
  return { id, name, color: colorFor(id) };
}
// The room this car is in, kept so a minimised or reloaded browser can rejoin as the same car.
const ACTIVE_FOR = 6 * 3600 * 1000;
function activeRoom() {
  try {
    const a = JSON.parse(localStorage.getItem('vroom:active') || 'null');
    return a && /^[A-Z0-9]{6}$/.test(a.code) && Date.now() - a.seen < ACTIVE_FOR ? a : null;
  } catch { return null; }
}
function colorFor(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 70% 62%)`;
}
function newCode() {
  const r = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(r, (b) => CODE_ABC[b % CODE_ABC.length]).join('');
}
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const showCode = (c) => c.slice(0, 3) + '-' + c.slice(3);

// ---------- transports ----------
// Supabase Realtime: one channel per room.
class SupabaseTransport {
  constructor() { this.client = null; this.ch = null; }
  async join(code, me, on) {
    const { RealtimeClient } = await import('./vendor/realtime.js');
    const ws = SUPABASE_URL.replace(/^http/, 'ws').replace(/\/$/, '') + '/realtime/v1';
    // worker: the keep-alive runs in a background worker, which browsers throttle far less
    // than the page while it is minimised or hidden.
    this.client = new RealtimeClient(ws, { params: { apikey: SUPABASE_ANON_KEY, eventsPerSecond: 20 }, worker: !!window.Worker, heartbeatIntervalMs: 20000 });
    const ch = this.client.channel('vroom-room-' + code, { config: { broadcast: { self: false }, presence: { key: me.id } } });
    this.ch = ch;
    ch.on('broadcast', { event: 'm' }, ({ payload }) => on.message(payload));
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState();
      on.members(Object.values(st).map((arr) => arr[0]).filter(Boolean));
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Timed out connecting to the room server.')), 12000);
      ch.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          clearTimeout(t);
          // Runs again after every automatic reconnect, so we reappear in the member list.
          await ch.track({ id: me.id, name: me.name, color: me.color, at: me.at });
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          clearTimeout(t);
          reject(err || new Error('Could not connect to the room server.'));
        }
      });
    });
  }
  send(msg) { return this.ch.send({ type: 'broadcast', event: 'm', payload: msg }); }
  rename(me) { return this.ch.track({ id: me.id, name: me.name, color: me.color, at: me.at }); }
  healthy() { return !!(this.client?.isConnected() && this.ch?.state === 'joined'); }
  async leave(quiet) {
    if (!quiet) try { await this.ch?.untrack(); } catch {}
    try { if (this.ch) await this.client.removeChannel(this.ch); } catch {}
    try { this.client?.disconnect(); } catch {}
  }
}

// Same-device test transport (browser tabs), used with ?transport=local.
class LocalTransport {
  async join(code, me, on) {
    this.me = me; this.on = on; this.peers = new Map();
    this.bc = new BroadcastChannel('vroom-room-' + code);
    this.bc.onmessage = ({ data }) => {
      if (data.t === 'p') { this.peers.set(data.p.id, { ...data.p, seen: Date.now() }); this.sync(); }
      else if (data.t === 'bye') { this.peers.delete(data.id); this.sync(); }
      else if (data.t === 'm') on.message(data.m);
    };
    this.beat = () => this.bc.postMessage({ t: 'p', p: { id: me.id, name: me.name, color: me.color, at: this.at } });
    this.at = me.at;
    this.timer = setInterval(() => { this.beat(); this.sync(); }, 1000);
    this.beat();
    this.sync();
  }
  sync() {
    const now = Date.now();
    for (const [id, p] of this.peers) if (now - p.seen > 3500) this.peers.delete(id);
    this.on.members([{ id: this.me.id, name: this.me.name, color: this.me.color, at: this.at }, ...this.peers.values()]);
  }
  send(msg) { this.bc.postMessage({ t: 'm', m: msg }); }
  rename(me) { this.me = me; this.beat(); this.sync(); }
  healthy() { return !this.closed; }
  leave(quiet) { clearInterval(this.timer); if (!quiet) this.bc.postMessage({ t: 'bye', id: this.me.id }); this.bc.close(); this.closed = true; }
}

// ---------- message checks (anyone with the code can send, so validate everything) ----------
function valid(m) {
  if (!m || typeof m !== 'object') return null;
  const str = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n;
  if (!str(m.id, 64) || !str(m.from, 64) || !str(m.name, 24) || typeof m.ts !== 'number') return null;
  const base = { id: m.id, from: m.from, name: m.name, ts: m.ts, color: colorFor(m.from) };
  switch (m.kind) {
    case 'bubble':
    case 'text':
      return str(m.text, MAX_TEXT) ? { ...base, kind: m.kind, text: m.text } : null;
    case 'voice':
      if (!str(m.audio, MAX_AUDIO_B64) || !str(m.mime, 60) || !/^audio\//.test(m.mime)) return null;
      return { ...base, kind: 'voice', audio: m.audio, mime: m.mime, dur: Math.min(MAX_VOICE_S + 1, Math.max(0, Number(m.dur) || 0)), live: m.live === true };
    case 'vc': {
      // One piece of a streamed voice message.
      if (!str(m.clip, 64) || !Number.isInteger(m.seq) || m.seq < 0 || m.seq > 200) return null;
      if (m.data !== undefined && !(typeof m.data === 'string' && m.data.length <= MAX_CHUNK_B64 && /^[A-Za-z0-9+/=]*$/.test(m.data))) return null;
      return { ...base, kind: 'vc', clip: m.clip, seq: m.seq, data: m.data || '', end: m.end === true, live: m.live === true, dur: Math.min(MAX_VOICE_S + 1, Math.max(0, Number(m.dur) || 0)) };
    }
    case 'horn':
    case 'locoff':
      return { ...base, kind: m.kind };
    case 'loc': {
      const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
      if (!num(m.lat, -90, 90) || !num(m.lon, -180, 180)) return null;
      return { ...base, kind: 'loc', acc: num(m.acc, 0, 5000) ? m.acc : null, lat: m.lat, lon: m.lon, spd: num(m.spd, 0, 150) ? m.spd : null, hdg: num(m.hdg, 0, 360) ? m.hdg : null };
    }
    case 'live':
    case 'talk':
      return { ...base, kind: m.kind, on: m.on === true, re: m.re === true };
    case 'rtc': {
      if (!str(m.to, 64)) return null;
      const out = { ...base, kind: 'rtc', to: m.to };
      if (m.sdp) {
        if (!m.sdp || !['offer', 'answer'].includes(m.sdp.type) || !str(m.sdp.sdp, 30000)) return null;
        out.sdp = { type: m.sdp.type, sdp: m.sdp.sdp };
      }
      if (m.cands) {
        if (!Array.isArray(m.cands)) return null;
        out.cands = m.cands.slice(0, 20).filter((c) => c && str(c.candidate, 1000) || (c && c.candidate === ''))
          .map((c) => ({ candidate: c.candidate, sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid.slice(0, 64) : null, sdpMLineIndex: Number.isInteger(c.sdpMLineIndex) ? c.sdpMLineIndex : null }));
      }
      return out;
    }
    case 'hello':
      return { ...base, kind: 'hello' };
    case 'history':
      if (!str(m.to, 64) || !Array.isArray(m.items)) return null;
      return { ...base, kind: 'history', to: m.to, items: m.items.slice(-30).map(valid).filter((x) => x && (x.kind === 'text' || x.kind === 'bubble')) };
    default:
      return null;
  }
}

// ---------- room state ----------
const me = loadMe();
let transport = null;
let room = null;      // code
let members = [];
let feed = [];        // messages shown
const seenIds = new Set();
const historyAnswered = new Set();
let moving = false, speedAt = 0;

const params = new URLSearchParams(location.search);
const useLocal = params.get('transport') === 'local';
const configured = useLocal || (SUPABASE_URL && SUPABASE_ANON_KEY);

function status(msg) { $('roomStatus').textContent = msg; }

// Hooks for the add-on modules.
const handlers = {};
const memberHooks = [], roomHooks = [];
const api = {
  me,
  room: () => room,
  members: () => members.map((p) => ({ ...p, color: colorFor(p.id) })),
  present: () => present.map((p) => p.id),
  send: (partial) => send(partial),
  on: (kind, fn) => (handlers[kind] ||= []).push(fn),
  onMembers: (fn) => memberHooks.push(fn),
  onRoom: (fn) => roomHooks.push(fn),
  getMic: () => getMic(),
};
const fire = (list, ...a) => list.forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } });
const mid = () => me.id.slice(0, 8) + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

async function join(code, { rejoin = false } = {}) {
  code = cleanCode(code);
  if (code.length !== 6) return status('A room code has 6 letters and numbers, like ABC-234.');
  if (!configured) return status('Rooms aren\'t set up yet: the site needs its Supabase project details (see the README).');
  status(rejoin ? 'Reconnecting to your room…' : 'Connecting…');
  $('createRoom').disabled = $('joinRoom').disabled = true;
  // Keep our place: the original join time decides who leads the convoy.
  const prev = activeRoom();
  me.at = prev && prev.code === code && prev.at ? prev.at : Date.now();
  quietUntil = Date.now() + 4000;
  joining = true;
  try {
    transport = useLocal ? new LocalTransport() : new SupabaseTransport();
    await transport.join(code, me, { message: receive, members: setMembers });
    joining = false;
  } catch (e) {
    joining = false;
    status((e && e.message) || 'Could not join the room.');
    transport = null;
    $('createRoom').disabled = $('joinRoom').disabled = false;
    if (rejoin) scheduleRejoin();
    return;
  }
  const same = room === code;
  room = code;
  saveActive();
  if (!same) { feed = []; seenIds.clear(); }
  localStorage.setItem('vroom:lastRoom', code);
  history.replaceState(null, '', '?room=' + code + (useLocal ? '&transport=local' : ''));
  $('roomCode').textContent = showCode(code);
  $('lobby').hidden = true;
  $('inroom').hidden = false;
  status('');
  renderFeed();
  updateTyping();
  send({ kind: 'hello' });
  if (!rejoin) system(`You joined room ${showCode(code)}. Share the code so others can join.`);
  else if (same) system('Reconnected');
  else system(`Back in room ${showCode(code)}.`);
  remember(code);
  roomEvent();
  fire(roomHooks, code);
  const saved = await loadHistory(code);
  if (room === code && saved.length) saved.map(valid).filter(Boolean).forEach((m) => add(m, { quiet: true }));
}
// Recently used rooms, for one-tap rejoin from the lobby.
function recentRooms() { try { return JSON.parse(localStorage.getItem('vroom:recent') || '[]').filter((c) => /^[A-Z0-9]{6}$/.test(c)); } catch { return []; } }
function remember(code) {
  localStorage.setItem('vroom:recent', JSON.stringify([code, ...recentRooms().filter((c) => c !== code)].slice(0, 4)));
  renderRecent();
}
function renderRecent() {
  const list = recentRooms();
  $('recent').innerHTML = list.length ? '<span class="muted">Recent:</span>' + list.map((c) => `<button class="chip" data-code="${c}">${showCode(c)}</button>`).join('') : '';
}
function roomEvent() { window.dispatchEvent(new CustomEvent('vroom-room', { detail: room })); }

function saveActive() {
  if (room) localStorage.setItem('vroom:active', JSON.stringify({ code: room, id: me.id, at: me.at, seen: Date.now() }));
}
async function leave() {
  localStorage.removeItem('vroom:active');
  clearTimeout(rejoinTimer);
  away.clear();
  stopRecording(true);
  releaseMic();
  try { await transport?.leave(); } catch {}
  transport = null;
  room = null;
  members = [];
  $('inroom').hidden = true;
  $('lobby').hidden = false;
  $('createRoom').disabled = $('joinRoom').disabled = false;
  history.replaceState(null, '', location.pathname + (useLocal ? '?transport=local' : ''));
  speechSynthesis?.cancel?.();
  roomEvent();
  fire(roomHooks, null);
}

function send(partial) {
  if (!transport) return null;
  const m = { id: mid(), from: me.id, name: me.name, ts: Date.now(), ...partial };
  try { transport.send(m); } catch {}
  return m;
}

function receive(raw) {
  const m = valid(raw);
  if (!m || m.from === me.id) return;
  if (handlers[m.kind]) fire(handlers[m.kind], m);
  if (['loc', 'locoff', 'live', 'talk', 'rtc'].includes(m.kind)) return;
  if (m.kind === 'horn') return gotHorn(m);
  if (m.kind === 'vc') return gotVoiceChunk(m);
  if (m.kind === 'hello') return answerHello(m);
  if (m.kind === 'history') {
    historyAnswered.add(m.to);
    if (m.to !== me.id) return;
    m.items.forEach((x) => add(x, { quiet: true }));
    return;
  }
  add(m);
}

// A newcomer says hello; one member (after a random pause, unless someone beat them to it)
// sends the recent text messages so the newcomer has context.
function answerHello(m) {
  const items = feed.filter((x) => x.kind === 'text' || x.kind === 'bubble').slice(-20)
    .map(({ id, from, name, ts, kind, text }) => ({ id, from, name, ts, kind, text }));
  if (!items.length) return;
  setTimeout(() => {
    if (historyAnswered.has(m.from) || !transport) return;
    historyAnswered.add(m.from);
    send({ kind: 'history', to: m.from, items });
  }, 200 + Math.random() * 900);
}

function add(m, { quiet = false } = {}) {
  if (seenIds.has(m.id)) return;
  seenIds.add(m.id);
  feed.push(m);
  feed.sort((a, b) => a.ts - b.ts);
  if (feed.length > 80) feed.splice(0, feed.length - 80);
  renderFeed();
  if (quiet || m.from === me.id) return;
  window.dispatchEvent(new Event('vroom-msg'));
  chirp();
  if (m.kind === 'voice') { if ($('autoPlay').checked && !(m.live && heardLive(m.from))) queueVoice(m); }
  else if ($('readAloud').checked) speak(`${m.name} says: ${m.text}`);
}
function system(text) {
  feed.push({ id: mid(), kind: 'system', text, ts: Date.now() });
  renderFeed();
}

// Cars that drop out (browser minimised, tunnel, app switch) stay listed as "away" for a few
// minutes before they count as having left, so a quick look at the map doesn't kick anyone out.
const AWAY_GRACE = 3 * 60 * 1000;
const away = new Map();   // id -> { p, since }
let quietUntil = 0;
let present = [];
function setMembers(list) {
  const before = new Set([...present.map((p) => p.id), ...away.keys()]);
  const now = new Set(list.map((p) => p.id));
  if (room) {
    for (const p of list) {
      if (away.has(p.id)) { away.delete(p.id); continue; }           // back again: no message
      // Right after we (re)connect, the list fills in with people already here: not news.
      if (!before.has(p.id) && p.id !== me.id && Date.now() > quietUntil) system(`${p.name} joined`);
    }
    for (const p of present) if (!now.has(p.id) && p.id !== me.id) away.set(p.id, { p, since: Date.now() });
  }
  present = list;
  showMembers();
}
function showMembers() {
  members = [...present, ...[...away.values()].map((a) => ({ ...a.p, away: true }))].sort((a, b) => (a.at || 0) - (b.at || 0));
  $('members').innerHTML = members.map((p) =>
    `<span class="av${p.away ? ' away' : ''}" style="--c:${colorFor(p.id)}" title="${esc(p.name)}${p.id === me.id ? ' (you)' : p.away ? ' (away)' : ''}">${esc(initial(p.name))}</span>`).join('');
  const awayN = away.size;
  $('memberCount').textContent = (present.length <= 1 && !awayN ? 'just you so far' : `${present.length} car${present.length === 1 ? '' : 's'}`) + (awayN ? ` · ${awayN} away` : '');
  fire(memberHooks, api.members());
}
setInterval(() => {
  let changed = false;
  for (const [id, a] of away) if (Date.now() - a.since > AWAY_GRACE) { away.delete(id); changed = true; if (room) system(`${a.p.name} left`); }
  if (changed) showMembers();
}, 10000);

// ---------- one car per tab ----------
const tabs = window.BroadcastChannel ? new BroadcastChannel('vroom-tabs') : null;
if (tabs) tabs.onmessage = ({ data }) => { if (data && data.q === me.id && room) tabs.postMessage({ a: me.id }); };
function idInUse(id) {
  if (!tabs) return Promise.resolve(false);
  return new Promise((res) => {
    const done = (v) => { tabs.removeEventListener('message', h); clearTimeout(t); res(v); };
    const h = ({ data }) => { if (data && data.a === id) done(true); };
    const t = setTimeout(() => done(false), 350);
    tabs.addEventListener('message', h);
    tabs.postMessage({ q: id });
  });
}
function newIdentity() {
  me.id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now();
  me.color = colorFor(me.id);
  sessionStorage.setItem('vroom:id', me.id);
}
// checkConnection must not take over a room another tab of this device is in.
function myActive() { const a = activeRoom(); return a && a.id === me.id ? a : null; }

// ---------- staying connected ----------
// Check the connection whenever the page comes back (un-minimised, screen on, network back) and
// every few seconds while visible; reconnect to the same room as the same car if it dropped.
let rejoinTimer = 0, rejoining = false, idChecked = false, joining = false;
function scheduleRejoin(ms = 4000) { clearTimeout(rejoinTimer); rejoinTimer = setTimeout(checkConnection, ms); }
async function checkConnection() {
  const a = myActive();
  if (!a || rejoining || joining || !idChecked) return;
  if (room === a.code && transport?.healthy()) { saveActive(); return; }
  rejoining = true;
  try { await transport?.leave(true); } catch {}
  transport = null;
  await join(a.code, { rejoin: true });
  rejoining = false;
}

// ---------- rendering ----------
function initial(name) { return (String(name).trim()[0] || '?').toUpperCase(); }
function time(ts) { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
function renderFeed() {
  const el = $('feed');
  // The Dash screen shows the last few.
  window.dispatchEvent(new CustomEvent('vroom-feed', { detail: feed.filter((m) => m.kind !== 'system').slice(-3)
    .map((m) => ({ who: m.from === me.id ? 'You' : m.name, text: m.kind === 'voice' ? (m.streaming ? 'Talking…' : 'Voice message') : m.text })) }));
  if (!feed.length) { el.innerHTML = '<div class="empty">No messages yet. Tap a bubble or hold to talk.</div>'; return; }
  el.innerHTML = feed.map((m) => {
    if (m.kind === 'system') return `<div class="sys">${esc(m.text)}</div>`;
    const mine = m.from === me.id;
    const who = `<span class="who">${mine ? 'You' : esc(m.name)} · ${time(m.ts)}</span>`;
    const av = `<span class="a" style="--c:${m.color || colorFor(m.from)}">${esc(initial(mine ? me.name : m.name))}</span>`;
    const body = m.kind === 'voice'
      ? `<button class="playv${m.streaming ? ' streaming' : ''}" data-id="${esc(m.id)}">${m.streaming ? '&#9679; Talking… ' + m.dur.toFixed(0) + ' s' : '&#9654; Voice message · ' + m.dur.toFixed(1) + ' s'}</button>`
      : `<span class="txt ${m.kind}">${esc(m.text)}</span>`;
    return `<div class="msg ${mine ? 'mine' : ''}">${av}<div>${who}<div>${body}</div></div></div>`;
  }).join('');
  el.scrollTop = el.scrollHeight;
}

// ---------- read aloud, chirp, voice playback ----------
function speak(text) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  speechSynthesis.speak(u);
}
let actx = null;
function chirp() {
  try {
    actx = audio();
    const t = actx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.15, t + i * 0.09 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.12);
      o.connect(g).connect(actx.destination);
      o.start(t + i * 0.09);
      o.stop(t + i * 0.09 + 0.15);
    });
  } catch {}
}
// Horn: a two-tone car horn, played on every car in the room.
function horn() {
  try {
    actx = audio();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime;
    const out = actx.createGain();
    const lp = actx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2600;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    out.gain.setValueAtTime(0.22, t + 0.5);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
    lp.connect(out).connect(actx.destination);
    [[415, 'square'], [520, 'square'], [415 * 2, 'sawtooth']].forEach(([f, type], i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.value = i === 2 ? 0.08 : 0.25;
      o.connect(g).connect(lp);
      o.start(t); o.stop(t + 0.65);
    });
  } catch {}
}
const lastHorn = new Map();
function gotHorn(m) {
  if (Date.now() - (lastHorn.get(m.from) || 0) < HORN_GAP) return;
  lastHorn.set(m.from, Date.now());
  horn();
  system(`${m.name} honked`);
}
export function sendBubble(text) {
  const m = send({ kind: 'bubble', text });
  if (m) { add(valid(m), { quiet: true }); saveMessage(room, m); }
}
let myHornAt = 0;
export function honk() {
  if (!room || Date.now() - myHornAt < HORN_GAP) return;
  myHornAt = Date.now();
  send({ kind: 'horn' });
  horn();
  system('You honked');
}

const voiceQueue = [];
let playing = null;
function queueVoice(m) { voiceQueue.push(m); if (!playing) playNext(); }
function playNext() {
  const m = voiceQueue.shift();
  if (!m) { playing = null; duck(false); return; }
  if (m.chunks) {
    playing = true;
    duck(true);
    playClip(m.chunks).then(playNext);
    return;
  }
  const bytes = Uint8Array.from(atob(m.audio), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: m.mime }));
  const a = new Audio(url);
  playing = a;
  duck(true);
  const done = () => { URL.revokeObjectURL(url); playNext(); };
  a.onended = done;
  a.onerror = done;
  a.play().catch(done);
}
// A piece of someone's voice message: show it in the feed and play it as it arrives.
let duckTimer = 0;
function gotVoiceChunk(c) {
  let m = feed.find((x) => x.id === c.clip && x.kind === 'voice');
  if (!m) {
    if (seenIds.has(c.clip)) return;
    seenIds.add(c.clip);
    m = { id: c.clip, from: c.from, name: c.name, ts: c.ts, color: c.color, kind: 'voice', chunks: [], dur: 0, streaming: true, live: c.live };
    feed.push(m);
    feed.sort((a, b) => a.ts - b.ts);
    if (feed.length > 80) feed.splice(0, feed.length - 80);
    window.dispatchEvent(new Event('vroom-msg'));
  }
  if (c.data) m.chunks[c.seq] = fromB64(c.data);
  m.dur = Math.max(m.dur, c.dur);
  clearTimeout(m.stale);
  if (c.end) m.streaming = false;
  else m.stale = setTimeout(() => { m.streaming = false; renderFeed(); }, 3000); // in case the last piece got lost
  renderFeed();
  if (!c.data || !$('autoPlay').checked || (c.live && heardLive(c.from))) return;
  const end = playChunk(c.clip, c.seq, m.chunks[c.seq]);
  duck(true);
  clearTimeout(duckTimer);
  duckTimer = setTimeout(() => { if (!playing) duck(false); }, secondsUntil(end) * 1000 + 200);
}
// Lower the engine sounds while someone is talking.
function duck(on) { window.dispatchEvent(new CustomEvent('vroom-duck', { detail: on })); }

// ---------- push to talk ----------
let stream = null, rec = null, recStart = 0, recTimer = null;
const isTesla = /Tesla\//.test(navigator.userAgent);
function micError(e) {
  if (e && e.name === 'NotAllowedError') {
    return /iPhone|iPad/.test(navigator.userAgent)
      ? 'Microphone is blocked. iPhone: Settings → Apps → Safari → Microphone → Allow (or Ask), then reload this page.'
      : 'Microphone is blocked. Allow it for this site in the browser settings, then reload.';
  }
  if (e && e.name === 'NotFoundError') return 'No microphone found on this device.';
  return e?.message || 'Could not use the microphone.';
}
const NO_MIC = isTesla
  ? 'The Tesla browser doesn\'t let websites use the microphone. You\'ll still hear everyone. To talk, open this room on your phone: tap Invite and scan the code.'
  : 'This browser does not let websites use the microphone. You\'ll still hear others, and bubbles and typed messages work.';
async function getMic() {
  if (stream && stream.getAudioTracks().some((t) => t.readyState === 'live')) return stream;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(NO_MIC);
  stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  return stream;
}
function releaseMic() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }
async function startRecording() {
  if (rec) return;
  audio(); // create the audio output inside the tap, so iPhones allow it
  try { await getMic(); } catch (e) { $('pttNote').textContent = micError(e); return; }
  if (!pttHeld) return; // let go before the mic was ready
  const clip = mid();
  let seq = 0, sent = 0;
  const live = liveOn();
  const mine = { id: clip, from: me.id, name: me.name, ts: Date.now(), color: me.color, kind: 'voice', chunks: [], dur: 0, streaming: true };
  rec = { clip, mine, cap: null, stopping: false };
  seenIds.add(clip);
  feed.push(mine);
  const r = rec;
  try {
    r.cap = await startCapture(stream, (bytes, secs) => {
      sent += secs;
      mine.chunks[seq] = bytes;
      mine.dur = sent;
      send({ kind: 'vc', clip, seq: seq++, data: toB64(bytes), live, dur: Math.round(sent * 10) / 10, end: false });
      renderFeed();
    });
  } catch (e) {
    rec = null;
    feed.splice(feed.indexOf(mine), 1);
    $('pttNote').textContent = 'Could not start recording: ' + (e?.message || e);
    return;
  }
  if (r.stopping || !pttHeld) { finishRecording(r); return; }
  recStart = performance.now();
  pttEls().forEach((b) => b.classList.add('rec'));
  duck(true);
  setTalking(true);
  renderFeed();
  recTimer = setInterval(() => {
    const s = (performance.now() - recStart) / 1000;
    $('ptt').querySelector('span').textContent = `Talking ${s.toFixed(0)} s · let go to stop`;
    $('pttRail').querySelector('span').textContent = `${s.toFixed(0)} s`;
    if (s >= MAX_VOICE_S) stopRecording();
  }, 200);
}
function stopRecording(cancel = false) {
  if (!rec) return;
  rec.stopping = true;
  rec.cancel = cancel;
  if (rec.cap) finishRecording(rec);
}
function finishRecording(r) {
  if (r.done) return;
  r.done = true;
  if (rec === r) rec = null;
  clearInterval(recTimer);
  r.cap?.stop();
  setTalking(false);
  pttEls().forEach((b) => b.classList.remove('rec'));
  $('ptt').querySelector('span').textContent = 'Hold to talk';
  $('pttRail').querySelector('span').textContent = 'Talk';
  duck(false);
  const m = r.mine;
  m.streaming = false;
  const seq = m.chunks.length;
  // The last piece was sent by stop(); this tells everyone the message is complete.
  send({ kind: 'vc', clip: r.clip, seq, live: liveOn(), dur: Math.round(m.dur * 10) / 10, end: true });
  if (!r.cancel && m.dur < 0.4) {
    feed.splice(feed.indexOf(m), 1);
    $('pttNote').textContent = 'Hold the button while you talk.';
  } else $('pttNote').textContent = '';
  renderFeed();
}
let pttHeld = false;
const pttEls = () => [$('ptt'), $('pttRail')];

// ---------- typing only while stopped ----------
// Drive Sync reports speed; while the car is moving the keyboard is turned off.
window.addEventListener('vroom-speed', (e) => { moving = e.detail > 5; speedAt = Date.now(); updateTyping(); });
setInterval(() => { if (moving && Date.now() - speedAt > 6000) { moving = false; updateTyping(); } }, 2000);
function updateTyping() {
  const input = $('textMsg');
  input.disabled = moving;
  $('textSend').disabled = moving;
  input.placeholder = moving ? 'Typing is off while driving: use bubbles or hold to talk' : 'Type a message';
}

// ---------- wiring ----------
export function initRooms() {
  $('myName').value = me.name;
  $('myName').addEventListener('change', () => {
    const v = $('myName').value.trim().slice(0, 24) || me.name;
    me.name = v;
    $('myName').value = v;
    localStorage.setItem('vroom:name', v);
    transport?.rename(me);
  });
  $('createRoom').addEventListener('click', () => join(newCode()));
  $('joinRoom').addEventListener('click', () => join($('joinCode').value));
  $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') join($('joinCode').value); });
  $('joinCode').addEventListener('input', (e) => {
    const c = cleanCode(e.target.value);
    e.target.value = c.length > 3 ? showCode(c) : c;
  });
  $('leaveRoom').addEventListener('click', leave);
  $('copyLink').addEventListener('click', () => openInvite(showCode(room), location.origin + location.pathname + '?room=' + room));
  $('horn').addEventListener('click', honk);
  $('recent').addEventListener('click', (e) => { const b = e.target.closest('[data-code]'); if (b) join(b.dataset.code); });
  renderRecent();
  initInvite();
  initConvoy(api);
  initLive(api);
  $('bubbles').innerHTML = BUBBLES.map((b) => `<button class="bubble">${esc(b)}</button>`).join('');
  $('bubbles').addEventListener('click', (e) => {
    const b = e.target.closest('.bubble');
    if (b) sendBubble(b.textContent);
  });
  $('textForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('textMsg').value.trim().slice(0, MAX_TEXT);
    if (!text || moving) return;
    const m = send({ kind: 'text', text });
    if (m) { add(valid(m), { quiet: true }); saveMessage(room, m); }
    $('textMsg').value = '';
  });
  $('feed').addEventListener('click', (e) => {
    const b = e.target.closest('.playv');
    if (!b) return;
    const m = feed.find((x) => x.id === b.dataset.id);
    if (m) queueVoice(m);
  });
  pttEls().forEach((ptt) => {
    ptt.addEventListener('pointerdown', (e) => { ptt.setPointerCapture(e.pointerId); pttHeld = true; startRecording(); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => ptt.addEventListener(ev, () => { if (!pttHeld) return; pttHeld = false; stopRecording(); }));
    ptt.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  $('micTest').addEventListener('click', async () => {
    audio();
    try { await getMic(); $('pttNote').textContent = 'Microphone works. Hold the button to talk.'; }
    catch (e) { $('pttNote').textContent = micError(e); }
  });
  ['readAloud', 'autoPlay'].forEach((id) => {
    const saved = localStorage.getItem('vroom:' + id);
    if (saved !== null) $(id).checked = saved === '1';
    $(id).addEventListener('change', () => localStorage.setItem('vroom:' + id, $(id).checked ? '1' : '0'));
  });
  const fromLink = cleanCode(params.get('room'));
  if (fromLink.length === 6) {
    $('joinCode').value = showCode(fromLink);
    status('You were invited to this room. Tap Join.');
  }
  if (!configured) status('Rooms need one-time setup (Supabase project details in config.js).');
  // Minimising or switching away does NOT leave the room: only the Leave button does.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkConnection(); });
  window.addEventListener('pageshow', () => checkConnection());
  window.addEventListener('online', () => checkConnection());
  window.addEventListener('focus', () => checkConnection());
  setInterval(() => { if (!document.hidden) checkConnection(); }, 8000);
  // Came back after the browser reloaded the page: rejoin straight away, unless another open tab
  // on this device is already that car (then this tab is a new car and joins normally).
  const a = activeRoom();
  idInUse(me.id).then((used) => {
    idChecked = true;
    if (used) { newIdentity(); return; }
    if (a && (!fromLink || fromLink === a.code)) { $('joinCode').value = showCode(a.code); status(''); join(a.code, { rejoin: true }); }
  });
}
