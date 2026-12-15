// Engine sound model, run on the audio thread.
// Each cylinder fires an exhaust pressure pulse at its point in the 720° four-stroke cycle.
// Pulses travel down one or more exhaust pipes, modelled as waveguides that ring at the
// pipe's resonance. On top of that: per-combustion variation (idle lope), intake roar,
// valve-train ticks, diesel knock, turbo spool and blow-off, and overrun crackle.

const TAU = Math.PI * 2;

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 800, minValue: 0, maxValue: 20000, automationRate: 'a-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
      { name: 'ignition', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    const c = options.processorOptions;
    this.c = c;
    this.alive = true;
    this.port.onmessage = (e) => { if (e.data === 'stop') this.alive = false; };

    const n = c.cyl;
    this.fire = c.fireAngles || Array.from({ length: n }, (_, i) => (720 / n) * i);
    this.bankOf = c.banks || new Array(n).fill(0);
    this.nb = Math.max(...this.bankOf) + 1;
    // Header delay per cylinder, plus a per-bank delay and level: the two banks reach the
    // listener from different distances, which keeps the uneven bank rhythm audible.
    const bd = c.bankDelay || [], bg = c.bankGain || [];
    this.headerS = (c.headers || new Array(n).fill(0)).map((s, k) => Math.round((s + (bd[this.bankOf[k]] || 0)) * sampleRate));
    this.seed = 0x9e3779b9 ^ ((Math.random() * 0xffffffff) | 0);
    // No two cylinders burn exactly alike.
    this.cylGain = Array.from({ length: n }, (_, k) => (bg[this.bankOf[k]] ?? 1) * (1 + (c.cylVar || 0) * (this.rand() * 2 - 1)));

    // Exhaust waveguides, one per bank. Round trip = 2 × pipe length / speed of sound.
    this.lines = [];
    for (let b = 0; b < this.nb; b++) {
      const len = (c.pipes && c.pipes[b]) || 2;
      const d = Math.max(8, Math.round((2 * len / 343) * sampleRate));
      this.lines.push({ buf: new Float32Array(d), i: 0, lp: 0 });
    }
    this.pan = this.nb === 1 ? [[0.5, 0.5]] : this.lines.map((_, b) => (b % 2 ? [0.38, 0.62] : [0.62, 0.38]));

    // Pulse pool.
    this.P = 48;
    this.pt = new Int32Array(this.P);      // samples since start (negative = header delay)
    this.pa = new Float32Array(this.P);    // amplitude
    this.pd = new Float32Array(this.P);    // decay envelope
    this.pr = new Float32Array(this.P);    // rise envelope
    this.pkd = new Float32Array(this.P);   // decay multiplier
    this.pkr = new Float32Array(this.P);   // rise multiplier
    this.pb = new Int8Array(this.P);       // bank
    this.pon = new Uint8Array(this.P);

    // Knock rings.
    this.K = 6;
    this.kph = new Float32Array(this.K);
    this.kinc = new Float32Array(this.K);
    this.kamp = new Float32Array(this.K);
    this.kdec = new Float32Array(this.K);

    this.theta = 0;
    this.wobble = 1;
    this.inLow = 0; this.inBand = 0; this.intakeEnv = 0;
    this.mechEnv = 0; this.mechLp = 0;
    this.boost = 0; this.whPh = 0; this.bov = 0; this.bovLow = 0; this.bovBand = 0; this.thrHigh = 0; this.hissLp = 0;
    this.overrun = 0;
    this.stPh = 0;
    this.tone1 = [0, 0]; this.tone2 = [0, 0];
    this.dcX = [0, 0]; this.dcY = [0, 0];
  }

  rand() { // xorshift32, 0..1
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }

  pulse(bank, amp, delay, widthS) {
    for (let p = 0; p < this.P; p++) {
      if (this.pon[p]) continue;
      const td = Math.max(widthS, 0.0009 * sampleRate);
      const tr = Math.max(td * 0.12, 2);
      this.pon[p] = 1; this.pb[p] = bank; this.pt[p] = -delay; this.pa[p] = amp;
      this.pd[p] = 1; this.pr[p] = 1;
      this.pkd[p] = Math.exp(-1 / td); this.pkr[p] = Math.exp(-1 / tr);
      return;
    }
  }

  knock(amp) {
    for (let k = 0; k < this.K; k++) {
      if (this.kamp[k] > 0.001) continue;
      this.kph[k] = 0;
      this.kinc[k] = (TAU * (3200 + this.rand() * 2800)) / sampleRate;
      this.kamp[k] = amp;
      this.kdec[k] = Math.exp(-1 / (0.0035 * sampleRate));
      return;
    }
  }

  ignite(cyl, rpm, thr, ign) {
    const c = this.c;
    const idleish = rpm < c.idle * 1.6 ? 1 : 0.35;
    const load = ign ? 0.22 + 0.78 * thr : 0.05;
    const amp = load * this.cylGain[cyl] * (1 + c.jitter * idleish * (this.rand() * 2 - 1));
    const widthS = (c.pulseDeg / Math.max(rpm * 6, 1)) * sampleRate;
    const bank = this.bankOf[cyl];
    this.pulse(bank, amp, this.headerS[cyl], widthS);

    if (!ign) return;
    // Overrun pops: unburnt fuel lighting off in the exhaust after the throttle closes.
    if (c.crackle && this.overrun > 0 && rpm > c.idle * 1.7 && this.rand() < c.crackle * 0.16 * this.overrun) {
      const d = Math.round((0.002 + this.rand() * 0.02) * sampleRate);
      this.pulse(bank, 1.2 + this.rand() * 1.6, this.headerS[cyl] + d, 0.0012 * sampleRate);
    }
    if (c.knock) this.knock(c.knock * (0.35 + 0.65 * thr) * (0.6 + 0.4 * this.rand()));
    this.mechEnv = 1;
    this.intakeEnv = 1;
  }

  // Two-pole tone filter, DC blocker (~20 Hz) and soft saturation for one channel.
  shape(ch, x, a) {
    this.tone1[ch] += a * (x - this.tone1[ch]);
    this.tone2[ch] += a * (this.tone1[ch] - this.tone2[ch]);
    const t = this.tone2[ch];
    const y = t - this.dcX[ch] + 0.9974 * this.dcY[ch];
    this.dcX[ch] = t; this.dcY[ch] = y;
    const g = y * this.c.gain;
    return g / (1 + Math.abs(g));
  }

  process(_in, outputs, params) {
    const out = outputs[0];
    const L = out[0], R = out[1] || out[0];
    const c = this.c;
    const rpmA = params.rpm, thrA = params.throttle;
    const ign = params.ignition[0] > 0.5;
    const sr = sampleRate;
    const n = this.fire.length;

    const toneDecay = (fc) => 1 - Math.exp((-TAU * fc) / sr);

    for (let i = 0; i < L.length; i++) {
      const rpm = rpmA.length > 1 ? rpmA[i] : rpmA[0];
      const thr = thrA.length > 1 ? thrA[i] : thrA[0];
      const rf = Math.min(1, rpm / c.redline);

      // Overrun state: rises when the throttle is shut at speed, fades over ~1.5 s.
      if (thr < 0.08 && rpm > c.idle * 1.7) this.overrun = Math.min(1, this.overrun + 4 / sr);
      else this.overrun = Math.max(0, this.overrun - 0.7 / sr);

      // Advance the crank and fire any cylinder whose angle we passed.
      const prev = this.theta;
      const u = prev + (rpm * 6 * this.wobble) / sr;
      for (let k = 0; k < n; k++) {
        const fa = this.fire[k];
        if ((fa >= prev && fa < u) || (fa + 720 >= prev && fa + 720 < u)) this.ignite(k, rpm, thr, ign);
      }
      if (u >= 720) {
        this.theta = u - 720;
        const idleish = rpm < c.idle * 1.6 ? 1 : 0.2;
        this.wobble = 1 + (c.lope || 0) * idleish * (this.rand() * 2 - 1);
      } else this.theta = u;

      // Sum pulses per bank and run them through the exhaust waveguides.
      let sl = 0, sr2 = 0;
      for (let b = 0; b < this.nb; b++) {
        let x = 0;
        for (let p = 0; p < this.P; p++) {
          if (!this.pon[p] || this.pb[p] !== b) continue;
          const t = this.pt[p]++;
          if (t < 0) continue;
          this.pd[p] *= this.pkd[p];
          this.pr[p] *= this.pkr[p];
          x += this.pa[p] * (1 - this.pr[p]) * this.pd[p];
          if (this.pd[p] < 0.0005) this.pon[p] = 0;
        }
        const ln = this.lines[b];
        const back = ln.buf[ln.i];
        ln.lp += 0.45 * (back - ln.lp);             // losses along the pipe
        const y = x - 0.62 * ln.lp;                 // open-end reflection inverts the wave
        ln.buf[ln.i] = y;
        ln.i = ln.i + 1 === ln.buf.length ? 0 : ln.i + 1;
        sl += y * this.pan[b][0];
        sr2 += y * this.pan[b][1];
      }
      let mono = 0;

      const nz = this.rand() * 2 - 1;

      // Intake roar: band-passed noise, pulsing with each intake stroke.
      this.intakeEnv *= 0.9992;
      if (c.intake) {
        const fc = Math.min(5500, c.intakeHz * (0.6 + 1.6 * rf));
        const f = 2 * Math.sin((Math.PI * fc) / sr);
        this.inLow += f * this.inBand;
        const hi = nz - this.inLow - 0.8 * this.inBand;
        this.inBand += f * hi;
        mono += this.inBand * c.intake * thr * (0.25 + 0.75 * rf) * (0.55 + 0.45 * this.intakeEnv);
      }

      // Valve train / mechanical tick.
      this.mechEnv *= 0.993;
      this.mechLp += 0.25 * (nz - this.mechLp);
      mono += (nz - this.mechLp) * this.mechEnv * (c.mech || 0) * (0.5 + rf);

      // Diesel knock rings.
      for (let k = 0; k < this.K; k++) {
        if (this.kamp[k] <= 0.001) continue;
        this.kph[k] += this.kinc[k];
        mono += Math.sin(this.kph[k]) * this.kamp[k];
        this.kamp[k] *= this.kdec[k];
      }

      // Turbo: spool lags the throttle; whistle and hiss scale with boost; blow-off on lift.
      if (c.turbo) {
        const target = thr * Math.max(0, Math.min(1, (rpm - c.idle * 1.4) / (c.redline * 0.45)));
        this.boost += (target - this.boost) * (target > this.boost ? 1.6 / sr : 6 / sr);
        if (thr > 0.5) this.thrHigh = 0.35 * sr; else if (this.thrHigh > 0) this.thrHigh--;
        if (thr < 0.2 && this.thrHigh > 0 && this.boost > 0.3) {
          this.bov = Math.min(1, this.boost * 1.3);
          this.boost *= 0.25;
          this.thrHigh = 0;
        }
        this.whPh += (TAU * (2200 + this.boost * 7000)) / sr;
        if (this.whPh > TAU) this.whPh -= TAU;
        this.hissLp += 0.3 * (nz - this.hissLp);
        mono += (Math.sin(this.whPh) * 0.035 + (nz - this.hissLp) * 0.05) * this.boost * c.turbo;
        if (this.bov > 0.001) {
          const fc = 700 + 2600 * this.bov;
          const f = 2 * Math.sin((Math.PI * fc) / sr);
          this.bovLow += f * this.bovBand;
          const hi = nz - this.bovLow - 0.5 * this.bovBand;
          this.bovBand += f * hi;
          mono += this.bovBand * this.bov * (c.bov || 0.4);
          this.bov *= Math.exp(-1 / (0.28 * sr));
        }
      }

      // Starter motor while cranking.
      if (!ign && rpm > 20) {
        this.stPh += (TAU * 170) / sr;
        const comp = 0.65 + 0.35 * Math.sin((this.theta / 720) * TAU * (n / 2));
        mono += (Math.sin(this.stPh) * 0.5 + Math.sin(this.stPh * 2.03) * 0.25 + nz * 0.25) * 0.13 * comp;
      }

      // Tone: darker at low load, brighter when it's working hard.
      const fc = c.bright * (0.45 + 0.55 * thr) * (0.55 + 0.6 * rf);
      const a = toneDecay(Math.min(fc, 12000));
      const xl = this.shape(0, sl + mono * 0.5, a);
      const xr = this.shape(1, sr2 + mono * 0.5, a);
      L[i] = xl;
      if (R !== L) R[i] = xr;
    }
    return this.alive;
  }
}

registerProcessor('engine', EngineProcessor);
