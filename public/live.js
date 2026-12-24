// Live voice: a real-time walkie-talkie between cars that turn it on. Each pair of cars opens a
// direct audio link (WebRTC); the room connection only carries the set-up messages.
// Your microphone is sent only while you hold a talk button. Voice messages are still streamed as well,
// so cars without a live link (or with live voice off) still hear you; cars that heard you live
// don't play the clip again.
//
// Direct links can fail on some mobile networks. Add a TURN server in config.js to fix that.

import { ICE_SERVERS } from './config.js';

const $ = (id) => document.getElementById(id);
let api = null;
let on = false;
let track = null;                 // our copy of the mic track, muted unless talking
const liveIds = new Set();        // cars that have live voice on
const peers = new Map();          // id -> { pc, audio, pending: [], outCands: [], timer }
const talking = new Set();        // ids talking right now

function iceServers() { return ICE_SERVERS && ICE_SERVERS.length ? ICE_SERVERS : [{ urls: 'stun:stun.l.google.com:19302' }]; }

export function liveOn() { return on; }
export function heardLive(id) { return on && peers.get(id)?.pc.connectionState === 'connected'; }

async function enable() {
  if (!window.RTCPeerConnection) { status('This browser does not support live voice. Hold to talk still works.'); $('liveVoice').checked = false; return; }
  try {
    const stream = await api.getMic();
    track = stream.getAudioTracks()[0].clone();
    track.enabled = false;
  } catch (e) {
    status(e.name === 'NotAllowedError' ? 'Microphone access was blocked, so live voice is off.' : e.message);
    $('liveVoice').checked = false;
    return;
  }
  on = true;
  api.send({ kind: 'live', on: true });
  liveIds.forEach(connect);
  render();
}
function disable(tell = true) {
  on = false;
  if (tell && api.room()) api.send({ kind: 'live', on: false });
  [...peers.keys()].forEach(close);
  track?.stop();
  track = null;
  talking.clear();
  render();
}

function peer(id) {
  let p = peers.get(id);
  if (p) return p;
  const pc = new RTCPeerConnection({ iceServers: iceServers() });
  const audio = new Audio();
  audio.autoplay = true;
  p = { pc, audio, pending: [], outCands: [], timer: 0 };
  peers.set(id, p);
  pc.addTrack(track, new MediaStream([track]));
  pc.ontrack = (e) => { audio.srcObject = e.streams[0] || new MediaStream([e.track]); audio.play().catch(() => {}); };
  // Candidates go out in small batches to keep the number of room messages down.
  pc.onicecandidate = (e) => {
    if (e.candidate) p.outCands.push(e.candidate.toJSON());
    if (!p.timer) p.timer = setTimeout(() => {
      p.timer = 0;
      if (p.outCands.length) api.send({ kind: 'rtc', to: id, cands: p.outCands.splice(0, 20) });
    }, 250);
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') close(id);
    render();
  };
  return p;
}
async function connect(id) {
  // The car with the smaller id makes the offer, so two cars never offer at once.
  if (!on || id === api.me.id || peers.has(id) || !liveIds.has(id) || !(api.me.id < id)) return;
  const p = peer(id);
  try {
    await p.pc.setLocalDescription(await p.pc.createOffer());
    api.send({ kind: 'rtc', to: id, sdp: { type: 'offer', sdp: p.pc.localDescription.sdp } });
  } catch { close(id); }
}
function close(id) {
  const p = peers.get(id);
  if (!p) return;
  clearTimeout(p.timer);
  try { p.pc.close(); } catch {}
  p.audio.srcObject = null;
  peers.delete(id);
  talking.delete(id);
  render();
}
async function onRtc(m) {
  if (m.to !== api.me.id || !on) return;
  try {
    if (m.sdp?.type === 'offer') {
      close(m.from);
      const p = peer(m.from);
      await p.pc.setRemoteDescription(m.sdp);
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      api.send({ kind: 'rtc', to: m.from, sdp: { type: 'answer', sdp: p.pc.localDescription.sdp } });
      p.pending.splice(0).forEach((c) => p.pc.addIceCandidate(c).catch(() => {}));
    } else if (m.sdp?.type === 'answer') {
      const p = peers.get(m.from);
      if (!p) return;
      await p.pc.setRemoteDescription(m.sdp);
      p.pending.splice(0).forEach((c) => p.pc.addIceCandidate(c).catch(() => {}));
    }
    if (m.cands) {
      const p = peers.get(m.from);
      if (!p) return;
      m.cands.forEach((c) => (p.pc.remoteDescription ? p.pc.addIceCandidate(c).catch(() => {}) : p.pending.push(c)));
    }
  } catch { close(m.from); }
}

// Holding a talk button opens the mic on every live link.
export function setTalking(b) {
  if (!on || !track) return;
  track.enabled = b;
  api.send({ kind: 'talk', on: b });
}

function status(t) { $('liveNote').textContent = t; }
function render() {
  if (!api) return;
  const names = (ids) => api.members().filter((p) => ids.has(p.id)).map((p) => p.name);
  const who = names(talking);
  if (who.length) { status(`${who.join(', ')} talking…`); return; }
  if (!on) { status(''); return; }
  const others = [...liveIds].filter((id) => id !== api.me.id);
  const connected = [...peers.values()].filter((p) => p.pc.connectionState === 'connected').length;
  if (!others.length) status('Live voice is on. Waiting for another car to turn it on.');
  else if (connected) status(`Live with ${connected} car${connected > 1 ? 's' : ''}. Hold to talk.`);
  else status('Connecting live voice…');
}
function duck() { window.dispatchEvent(new CustomEvent('vroom-duck', { detail: talking.size > 0 })); }

export function initLive(roomApi) {
  api = roomApi;
  const box = $('liveVoice');
  box.addEventListener('change', () => (box.checked ? enable() : disable()));
  api.on('live', (m) => {
    if (m.on) {
      const isNew = !liveIds.has(m.from);
      liveIds.add(m.from);
      if (on && isNew && !m.re) api.send({ kind: 'live', on: true, re: true });
      connect(m.from);
    } else { liveIds.delete(m.from); close(m.from); }
    render();
  });
  // Tell a newcomer we're live, so they can link up when they turn it on.
  api.on('hello', () => { if (on) api.send({ kind: 'live', on: true, re: true }); });
  api.on('rtc', onRtc);
  api.on('talk', (m) => {
    if (m.on && heardLive(m.from)) talking.add(m.from); else talking.delete(m.from);
    duck(); render();
  });
  api.onMembers((members) => {
    const ids = new Set(members.map((p) => p.id));
    for (const id of [...liveIds]) if (!ids.has(id)) liveIds.delete(id);
    for (const id of [...peers.keys()]) if (!ids.has(id)) close(id);
    for (const id of [...talking]) if (!ids.has(id)) talking.delete(id);
    render();
  });
  api.onRoom((code) => {
    if (!code) { disable(false); liveIds.clear(); box.checked = false; }
  });
}
