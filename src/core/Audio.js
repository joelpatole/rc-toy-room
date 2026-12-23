/**
 * Procedural WebAudio sound: electric RC motor whine, tyre noise and
 * one-shot effects. No audio files required.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('rc-muted') === '1';
    this.lastImpact = 0;
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Motor: two detuned oscillators → low-pass
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'lowpass';
    this.motorFilter.frequency.value = 1200;
    this.motorFilter.Q.value = 4;
    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    const o2g = ctx.createGain();
    o2g.gain.value = 0.35;
    this.osc1.connect(this.motorFilter);
    this.osc2.connect(o2g).connect(this.motorFilter);
    this.motorFilter.connect(this.motorGain).connect(this.master);
    this.osc1.start();
    this.osc2.start();

    // Tyre screech (band-passed noise) and rolling rumble
    this.screechGain = this.loopNoise('bandpass', 2400, 6);
    this.rollGain = this.loopNoise('lowpass', 300, 0.7);
  }

  loopNoise(type, freq, q) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    return g;
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('rc-muted', m ? '1' : '0');
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Continuous engine/tyre update each frame. */
  updateCar({ speedRatio, throttle, slip, grounded, boosting, truck, active }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const on = active ? 1 : 0;
    const base = truck ? 70 : 110;
    const range = truck ? 520 : 820;
    const f = base + Math.min(1.3, Math.abs(speedRatio)) * range + (boosting ? 140 : 0) + (grounded ? 0 : Math.abs(throttle) * 180);
    this.osc1.frequency.setTargetAtTime(f, t, 0.05);
    this.osc2.frequency.setTargetAtTime(f * 0.501, t, 0.05);
    this.motorFilter.frequency.setTargetAtTime(600 + f * 2.2, t, 0.08);
    const vol = (0.018 + Math.abs(throttle) * 0.05 + Math.min(1, Math.abs(speedRatio)) * 0.03) * on;
    this.motorGain.gain.setTargetAtTime(vol, t, 0.06);
    this.screechGain.gain.setTargetAtTime(grounded ? Math.min(0.12, slip * 0.12) * on : 0, t, 0.05);
    this.rollGain.gain.setTargetAtTime(grounded ? Math.min(0.25, Math.abs(speedRatio) * 0.25) * on : 0, t, 0.08);
  }

  // ───────────── one-shots ─────────────

  tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noise(dur, { freq = 800, q = 1, vol = 0.3, type = 'lowpass', delay = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  impact(strength, kind = 'thud') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpact < 0.04) return;
    this.lastImpact = now;
    const v = Math.min(0.5, 0.05 + strength * 0.08);
    switch (kind) {
      case 'pin': this.tone(900, 0.12, { type: 'triangle', vol: v, slide: -300 }); this.noise(0.08, { freq: 3000, vol: v * 0.5, type: 'highpass' }); break;
      case 'click': this.tone(1800, 0.04, { type: 'square', vol: v * 0.4 }); break;
      case 'wood': this.tone(420, 0.1, { type: 'triangle', vol: v, slide: -120 }); this.noise(0.05, { freq: 1500, vol: v * 0.4 }); break;
      case 'can': this.tone(1400, 0.25, { type: 'sine', vol: v * 0.6, slide: 200 }); this.noise(0.06, { freq: 5000, type: 'highpass', vol: v * 0.4 }); break;
      case 'ceramic': this.tone(2200, 0.18, { type: 'sine', vol: v * 0.6 }); break;
      case 'ball': this.tone(140, 0.12, { type: 'sine', vol: v, slide: -60 }); break;
      case 'soft': this.noise(0.08, { freq: 400, vol: v * 0.6 }); break;
      case 'cardboard': this.noise(0.12, { freq: 600, q: 2, vol: v, type: 'bandpass' }); break;
      case 'wall': this.noise(0.15, { freq: 250, vol: v * 1.2 }); this.tone(80, 0.12, { vol: v * 0.8, slide: -30 }); break;
      default: this.noise(0.1, { freq: 500, vol: v }); this.tone(120, 0.08, { vol: v * 0.6, slide: -40 });
    }
  }

  star() {
    [988, 1319, 1568, 1976].forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', vol: 0.12, delay: i * 0.06 }));
  }

  stunt() {
    this.tone(660, 0.15, { type: 'square', vol: 0.06 });
    this.tone(990, 0.2, { type: 'square', vol: 0.06, delay: 0.08 });
  }

  /** Race countdown: three short beeps, then a long high one. */
  countBeep(final) {
    this.tone(final ? 1175 : 587, final ? 0.6 : 0.18, { type: 'square', vol: 0.09 });
  }

  bounce() {
    this.tone(180, 0.35, { type: 'sine', vol: 0.25, slide: 380 });
  }

  boost() {
    this.noise(0.5, { freq: 900, q: 0.7, vol: 0.2, type: 'bandpass' });
  }

  mission() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.22, { type: 'square', vol: 0.07, delay: i * 0.11 }));
  }

  splash(strength = 0.5) {
    this.noise(0.5 + strength * 0.4, { freq: 1400, q: 0.6, vol: 0.12 + strength * 0.25, type: 'bandpass' });
    this.tone(260, 0.18, { type: 'sine', vol: 0.06 + strength * 0.08, slide: -140 });
  }

  /** A cat's protest. `volume` 0..1 for distance. */
  meow(volume = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, dur = 0.55, base = 620 + Math.random() * 120;
    const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(base * 0.8, t);
    o.frequency.linearRampToValueAtTime(base * 1.5, t + 0.12);
    o.frequency.linearRampToValueAtTime(base * 0.75, t + dur);
    // The mouth opens and closes: mee-ow
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(2600, t);
    f.frequency.linearRampToValueAtTime(1500, t + 0.2);
    f.frequency.linearRampToValueAtTime(650, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3 * volume, t + 0.05);
    g.gain.setValueAtTime(0.3 * volume, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  click() {
    this.tone(1200, 0.05, { type: 'triangle', vol: 0.08 });
  }

  booster() {
    this.tone(300, 0.4, { type: 'sawtooth', vol: 0.08, slide: 900 });
  }
}
