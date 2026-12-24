// Voice messages that work the same on every browser (Tesla, iPhone Safari, Android, desktop).
//
// Browsers' own recorders produce different formats (iPhone: AAC/mp4, Chrome and the Tesla browser:
// WebM/Opus), and a car or phone often can't play the other's format. So the site records raw audio
// itself, squeezes it with 4-bit ADPCM at 16 kHz (8 KB a second, clear enough for speech), and
// sends it in small pieces while you talk. Other cars play each piece as it arrives through Web
// Audio, which the site unlocks on your first tap, so you're heard about half a second later
// instead of after you let go.

export const RATE = 16000;     // samples a second sent
const CHUNK_S = 0.4;           // seconds of audio in each room message
const JITTER = 0.25;           // seconds of buffer on the receiving side

// ---------- one shared audio output, unlocked by the first tap ----------
let ctx = null;
export function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  return ctx;
}
function unlock() {
  const c = audio();
  if (c.state !== 'running') c.resume().catch(() => {});
  // iOS also needs a sound started from the tap itself.
  try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(); } catch {}
}
['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); });

// ---------- IMA ADPCM (4 bits a sample) ----------
const STEPS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const IDX = [-1, -1, -1, -1, 2, 4, 6, 8];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Each piece starts with its own predictor and step, so a lost piece doesn't spoil the next one.
export function encode(f32) {
  const n = f32.length;
  const out = new Uint8Array(3 + Math.ceil(n / 2));
  let pred = clamp(Math.round(f32[0] * 32767), -32768, 32767), idx = 20;
  out[0] = pred & 255; out[1] = (pred >> 8) & 255; out[2] = idx;
  for (let i = 0; i < n; i++) {
    const s = clamp(Math.round(f32[i] * 32767), -32768, 32767);
    const step = STEPS[idx];
    let diff = s - pred, code = 0;
    if (diff < 0) { code = 8; diff = -diff; }
    let delta = step >> 3;
    if (diff >= step) { code |= 4; diff -= step; delta += step; }
    if (diff >= step >> 1) { code |= 2; diff -= step >> 1; delta += step >> 1; }
    if (diff >= step >> 2) { code |= 1; delta += step >> 2; }
    pred = clamp(code & 8 ? pred - delta : pred + delta, -32768, 32767);
    idx = clamp(idx + IDX[code & 7], 0, 88);
    if (i & 1) out[3 + (i >> 1)] |= code << 4; else out[3 + (i >> 1)] = code;
  }
  return out;
}
export function decode(bytes) {
  const n = (bytes.length - 3) * 2;
  const out = new Float32Array(Math.max(0, n));
  let pred = (bytes[0] | (bytes[1] << 8)) << 16 >> 16, idx = clamp(bytes[2], 0, 88);
  for (let i = 0; i < n; i++) {
    const code = (bytes[3 + (i >> 1)] >> ((i & 1) * 4)) & 15;
    const step = STEPS[idx];
    let delta = step >> 3;
    if (code & 4) delta += step;
    if (code & 2) delta += step >> 1;
    if (code & 1) delta += step >> 2;
    pred = clamp(code & 8 ? pred - delta : pred + delta, -32768, 32767);
    idx = clamp(idx + IDX[code & 7], 0, 88);
    out[i] = pred / 32768;
  }
  return out;
}
export const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------- recording ----------
// Calls onChunk(bytes, seconds) every CHUNK_S while recording; stop() sends what's left.
const WORKLET = `registerProcessor('vroom-capture', class extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
});`;
let workletReady = null;
export async function startCapture(stream, onChunk) {
  const c = audio();
  if (c.state !== 'running') await c.resume().catch(() => {});
  const src = c.createMediaStreamSource(stream);
  const sink = c.createGain();
  sink.gain.value = 0;
  sink.connect(c.destination);
  const ratio = c.sampleRate / RATE;
  const per = Math.round(RATE * CHUNK_S);
  let buf = new Float32Array(per), fill = 0, pos = 0, last = 0, sent = 0;
  const flush = () => {
    if (!fill) return;
    const piece = buf.slice(0, fill);
    sent += fill / RATE;
    onChunk(encode(piece), fill / RATE);
    fill = 0;
  };
  // Downsample to 16 kHz with a simple averaging filter.
  const take = (input) => {
    for (let i = 0; i < input.length; i++) {
      const v = input[i];
      last += v; pos++;
      if (pos >= ratio) {
        buf[fill++] = clamp((last / pos) * 1.6, -1, 1); // a little gain: speech in a car is quiet
        last = 0; pos -= ratio; if (pos < 0) pos = 0;
        if (fill === per) flush();
      }
    }
  };
  let node;
  try {
    if (!c.audioWorklet) throw new Error('no worklet');
    workletReady ||= c.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
    await workletReady;
    node = new AudioWorkletNode(c, 'vroom-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = (e) => take(e.data);
  } catch {
    node = c.createScriptProcessor(2048, 1, 1);
    node.onaudioprocess = (e) => take(e.inputBuffer.getChannelData(0));
  }
  src.connect(node);
  node.connect(sink);
  return {
    stop() {
      try { src.disconnect(); node.disconnect(); sink.disconnect(); } catch {}
      if (node.port) node.port.onmessage = null; else node.onaudioprocess = null;
      flush();
      return sent;
    },
  };
}

// ---------- playback ----------
// Pieces of a clip are scheduled back to back as they arrive. Returns the time it will finish.
const streams = new Map(); // clip id -> { next, seq }
export function playChunk(clip, seq, bytes, gain = 1) {
  const c = audio();
  if (c.state !== 'running') c.resume().catch(() => {});
  let s = streams.get(clip);
  if (!s) { s = { next: 0, seq: -1 }; streams.set(clip, s); setTimeout(() => streams.delete(clip), 60000); }
  if (seq <= s.seq) return s.next;
  s.seq = seq;
  const pcm = decode(bytes);
  if (!pcm.length) return s.next;
  const b = c.createBuffer(1, pcm.length, RATE);
  b.copyToChannel ? b.copyToChannel(pcm, 0) : b.getChannelData(0).set(pcm);
  const node = c.createBufferSource();
  node.buffer = b;
  const g = c.createGain();
  g.gain.value = gain;
  node.connect(g).connect(c.destination);
  const at = Math.max(c.currentTime + (s.next ? 0.02 : JITTER), s.next);
  node.start(at);
  s.next = at + b.duration;
  return s.next;
}
// Whole clip (from the feed). Returns a promise that resolves when it has played.
export function playClip(chunks) {
  const c = audio();
  if (c.state !== 'running') c.resume().catch(() => {});
  const parts = chunks.filter(Boolean).map(decode);
  const len = parts.reduce((a, p) => a + p.length, 0);
  if (!len) return Promise.resolve();
  const b = c.createBuffer(1, len, RATE);
  const ch = b.getChannelData(0);
  let o = 0;
  for (const p of parts) { ch.set(p, o); o += p.length; }
  const node = c.createBufferSource();
  node.buffer = b;
  node.connect(c.destination);
  node.start(c.currentTime + 0.05);
  return new Promise((res) => { node.onended = res; setTimeout(res, (b.duration + 1) * 1000); });
}
export function secondsUntil(t) { return Math.max(0, t - audio().currentTime); }
