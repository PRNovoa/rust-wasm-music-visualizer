// The song scan off the page's thread: its own instance of the Rust kernel (the page sends the
// compiled module), one scan, the SONG values and the cue timeline back. See prescan.js.
import { runScan } from './prescan.js';

self.onmessage = async ({ data }) => {
  try {
    const instance = await WebAssembly.instantiate(data.module);
    const { values, cues } = runScan(instance.exports, data, (progress) => self.postMessage({ progress }));
    self.postMessage({ values, cues }, [values.buffer, cues.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
