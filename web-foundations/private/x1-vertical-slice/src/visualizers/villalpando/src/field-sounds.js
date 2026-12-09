// The sounds of playing the field: the rustle of wheat under your hand, the rush of
// a gust and the wings of the pigeons. All made from filtered noise, no recordings.
// They have their own small audio graph, outside the analyser, so the field never
// hears itself (no feedback from your gusts into the music that makes the gusts).
export class FieldSounds {
  constructor() {
    this.context = null;
    this.level = 0.7;
    this.muted = false;
  }
  /** Start on a user gesture (browsers only allow sound after one). */
  start() {
    if (this.context || typeof AudioContext === 'undefined') return;
    try {
      this.context = new AudioContext();
    } catch {
      return; // no sound is a fine fallback: the field still works
    }
    const ctx = this.context;
    const seconds = 2;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    // The rustle: always running, silent until the hand moves.
    const rustle = ctx.createBufferSource();
    rustle.buffer = this.noise;
    rustle.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 4200;
    band.Q.value = 0.7;
    this.rustleGain = ctx.createGain();
    this.rustleGain.gain.value = 0;
    rustle.connect(band).connect(this.rustleGain).connect(this.master);
    rustle.start();
    this.applyLevel();
  }
  setLevel(level, muted) {
    this.level = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
    this.muted = Boolean(muted);
    this.applyLevel();
  }
  applyLevel() {
    if (!this.context) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.level, this.context.currentTime, 0.05);
  }
  /** Hand pressure 0..1 from Rust: louder and brighter the harder you brush. */
  rustle(pressure) {
    if (!this.context || this.context.state !== 'running') return;
    const p = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0;
    this.rustleGain.gain.setTargetAtTime(p * p * 0.22, this.context.currentTime, 0.04);
  }
  /** A gust: noise through a low-pass filter that opens and closes, about two seconds. */
  gust(strength) {
    if (!this.context || this.context.state !== 'running') return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const s = Math.min(1, Math.max(0, strength || 0));
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(250, now);
    filter.frequency.exponentialRampToValueAtTime(900 + 1600 * s, now + 0.7);
    filter.frequency.exponentialRampToValueAtTime(220, now + 2.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12 + 0.3 * s, now + 0.5);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now, Math.random());
    source.stop(now + 2.4);
  }
  /** Wings: short bursts of noise about fourteen times a second, fading away. */
  wings() {
    if (!this.context || this.context.state !== 'running') return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    for (let i = 0; i < 30; i++) {
      const t = now + i / 14;
      const level = 0.28 * Math.exp(-i / 12);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(level, t + 0.015);
      gain.gain.linearRampToValueAtTime(0, t + 0.06);
    }
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now);
    source.stop(now + 2.3);
  }
  resume() { this.context?.resume().catch(() => {}); }
  dispose() {
    this.context?.close().catch(() => {});
    this.context = null;
  }
}
