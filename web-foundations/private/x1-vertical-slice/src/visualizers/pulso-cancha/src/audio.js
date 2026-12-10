import { clamp, extractFeatures, silence } from './features.js';

// Deterministic in-memory WAV fallback generator in case static audio files are unreachable.
export function buildSyntheticWavBlob() {
  const sampleRate = 44100;
  const seconds = 12;
  const count = sampleRate * seconds;
  const buffer = new ArrayBuffer(44 + count * 2);
  const view = new DataView(buffer);
  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  writeAscii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, count * 2, true);

  for (let i = 0; i < count; i++) {
    const t = i / sampleRate;
    let sample = 0;
    if (t < 3) {
      sample = Math.sin(2 * Math.PI * 95 * t) * 0.45;
    } else if (t < 6) {
      sample = (Math.sin(2 * Math.PI * 110 * t) * 0.35 + Math.sin(2 * Math.PI * 420 * t) * 0.2);
    } else if (t < 9) {
      sample = (Math.sin(2 * Math.PI * 120 * t) * 0.25 + Math.sin(2 * Math.PI * 4400 * t) * 0.3);
    } else if (t < 10.5) {
      const env = Math.max(0, 1 - (t - 9) / 1.5);
      sample = Math.sin(2 * Math.PI * 85 * t) * 0.4 * env;
    }
    view.setInt16(44 + i * 2, Math.round(clamp(sample, -1, 1) * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

// Single HTMLAudioElement + single Web Audio graph owner.
export class AudioTransport {
  constructor({ fixtureUrl, demoTrackUrl, onChange = () => {}, onDiscontinuity = () => {} }) {
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.fixtureUrl = fixtureUrl;
    this.demoTrackUrl = demoTrackUrl;
    this.onChange = onChange;
    this.onDiscontinuity = onDiscontinuity;
    this.gain = 0.7;
    this.muted = false;
    this.state = 'ready';
    this.name = 'Señal de prueba de estudio';
    this.message = 'Señal lista. Elige un archivo de audio local o pulsa Reproducir.';
    this.pending = false;
    this.generation = 0;
    this.events = new AbortController();

    const listen = (type, fn) => this.audio.addEventListener(type, fn, { signal: this.events.signal });
    listen('loadedmetadata', () => this.notify());
    listen('timeupdate', () => this.notify());
    listen('playing', () => {
      this.state = 'playing';
      this.message = `Reproduciendo: ${this.name}`;
      this.notify();
    });
    listen('waiting', () => {
      if (!this.audio.paused) {
        this.state = 'loading';
        this.message = 'Cargando búfer de audio…';
        this.notify();
      }
    });
    listen('pause', () => {
      if (this.state === 'playing' || this.state === 'loading') {
        this.state = 'paused';
        this.message = 'En pausa.';
        this.notify();
      }
    });
    listen('ended', () => {
      this.state = 'ended';
      this.message = 'Pista finalizada. Pulsa Reproducir para escuchar de nuevo.';
      this.notify();
    });
    listen('error', () => {
      this.generation++;
      this.pending = false;
      this.state = 'error';
      this.message =
        'No se puede decodificar este archivo de audio. Elige otro archivo o usa la señal de prueba.';
      this.notify();
    });
    listen('seeking', () => this.onDiscontinuity());

    this.audio.src = fixtureUrl;
  }

  notify() {
    if (!this.disposed) this.onChange(this);
  }

  get duration() {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
  }

  get playing() {
    return !this.audio.paused && !this.audio.ended;
  }

  async prepare() {
    if (!this.context) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.context = new AudioCtx();
      this.source = this.context.createMediaElementSource(this.audio);
      this.volume = this.context.createGain();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0; // Rust owns temporal dynamics and damping.
      this.waveform = new Float32Array(this.analyser.fftSize);
      this.spectrum = new Float32Array(this.analyser.frequencyBinCount);
      this.source.connect(this.volume).connect(this.analyser).connect(this.context.destination);
      this.volume.gain.value = this.muted ? 0 : this.gain;
    }
    await this.context.resume();
    if (this.context.state !== 'running') {
      throw Error('El motor de audio no pudo iniciarse. Pulsa Reproducir para reintentar.');
    }
  }

  async toggle() {
    if (this.disposed) return;
    if (this.playing || this.pending) {
      this.generation++;
      this.pending = false;
      this.audio.pause();
      this.state = 'paused';
      this.message = 'En pausa.';
      this.notify();
      return;
    }
    const token = ++this.generation;
    this.pending = true;
    this.state = 'loading';
    this.message = 'Iniciando audio…';
    this.notify();
    try {
      await this.prepare();
      if (token !== this.generation || this.disposed) return;
      await this.audio.play();
    } catch (error) {
      if (token !== this.generation || this.disposed) return;
      this.state = 'error';
      this.message = `Audio no disponible (${error.message}). Elige otro archivo o usa la señal de prueba.`;
    } finally {
      if (token === this.generation) {
        this.pending = false;
        this.notify();
      }
    }
  }

  loadFile(file) {
    if (!file) return false;
    const plausible =
      file.type.startsWith('audio/') ||
      (!file.type && /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i.test(file.name));
    if (!file.size || !plausible) {
      this.state = 'error';
      this.message =
        'Archivo no válido: selecciona un archivo de audio no vacío (MP3, WAV, Ogg, M4A o FLAC).';
      this.notify();
      return false;
    }
    this.replace(URL.createObjectURL(file), file.name, true);
    return true;
  }

  replace(url, name, owned = false) {
    this.generation++;
    this.pending = false;
    this.audio.pause();
    const oldUrl = this.objectUrl;
    this.objectUrl = owned ? url : null;
    this.name = name;
    this.audio.src = url;
    this.audio.load();
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    this.state = 'ready';
    this.message = `Pista lista: ${name}`;
    this.onDiscontinuity();
    this.notify();
  }

  useFixture() {
    if (this.fixtureUrl) {
      this.replace(this.fixtureUrl, 'Señal de prueba de estudio', false);
    } else {
      const blob = buildSyntheticWavBlob();
      this.replace(URL.createObjectURL(blob), 'Señal sintética generada', true);
    }
  }

  useDemoTrack() {
    if (this.demoTrackUrl) {
      this.replace(this.demoTrackUrl, 'Thais Theme · Owls', false);
    }
  }

  setLoop(value) {
    this.audio.loop = Boolean(value);
    this.notify();
  }

  setGain(value) {
    this.gain = clamp(value);
    this.applyGain();
  }

  setMuted(value) {
    this.muted = Boolean(value);
    this.applyGain();
  }

  applyGain() {
    if (this.volume) {
      this.volume.gain.setTargetAtTime(this.muted ? 0 : this.gain, this.context.currentTime, 0.02);
    }
    this.notify();
  }

  seek(seconds) {
    if (!this.duration) return;
    this.audio.currentTime = clamp(seconds, 0, this.duration);
    this.onDiscontinuity();
    this.notify();
  }

  reset() {
    this.generation++;
    this.pending = false;
    this.audio.pause();
    this.seek(0);
    this.gain = 0.7;
    this.muted = false;
    this.audio.loop = false;
    this.state = this.audio.error ? 'error' : 'ready';
    this.message = this.audio.error
      ? 'Elige otro archivo de audio o pulsa Señal de prueba.'
      : 'Reiniciado. Pulsa Reproducir cuando quieras.';
    this.applyGain();
    this.onDiscontinuity();
  }

  features() {
    if (
      !this.analyser ||
      !this.playing ||
      this.audio.seeking ||
      this.muted ||
      this.gain === 0 ||
      this.context.state !== 'running'
    ) {
      return silence();
    }
    this.analyser.getFloatTimeDomainData(this.waveform);
    this.analyser.getFloatFrequencyData(this.spectrum);
    return extractFeatures(this.waveform, this.spectrum, this.context.sampleRate, this.analyser.fftSize);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.events.abort();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.source?.disconnect();
    this.volume?.disconnect();
    this.analyser?.disconnect();
    this.context?.close().catch(() => {});
  }
}
