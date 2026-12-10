// Optional live input: the field listens to the room instead of a track. Blow on the
// microphone and the wheat bends. The signal goes only to the analyser, never to the
// speakers (that would howl), and nothing is recorded or sent anywhere.
import { extractFeatures, silence } from './features.js';

export class Microphone {
  constructor() {
    this.active = false;
    this.message = '';
  }
  async start() {
    if (this.active) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.message = 'This browser cannot use a microphone here (it needs HTTPS or localhost).';
      return false;
    }
    try {
      // No echo cancellation or automatic gain: we want the real level of the room.
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      this.context = new AudioContext();
      await this.context.resume();
      this.source = this.context.createMediaStreamSource(this.stream);
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0;
      this.waveform = new Float32Array(this.analyser.fftSize);
      this.spectrum = new Float32Array(this.analyser.frequencyBinCount);
      this.source.connect(this.analyser);
      this.active = true;
      this.message = 'Listening to the microphone. Blow, clap or sing.';
      return true;
    } catch (error) {
      this.stop();
      this.message = error?.name === 'NotAllowedError' ? 'Microphone permission was refused. The field still plays with tracks.' : `The microphone could not start (${error?.message ?? 'unknown error'}).`;
      return false;
    }
  }
  features() {
    if (!this.active || !this.analyser) return silence();
    this.analyser.getFloatTimeDomainData(this.waveform);
    this.analyser.getFloatFrequencyData(this.spectrum);
    return extractFeatures(this.waveform, this.spectrum, this.context.sampleRate, this.analyser.fftSize);
  }
  stop() {
    this.active = false;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.source?.disconnect();
    this.context?.close().catch(() => {});
    this.stream = this.source = this.analyser = this.context = null;
  }
}
