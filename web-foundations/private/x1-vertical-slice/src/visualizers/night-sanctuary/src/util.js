// Small pure helpers. Feature extraction lives in Rust (rust/src/lib.rs, `features`).
export const clamp = (value, min = 0, max = 1) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
export const silence = () => ({ rms: 0, bass: 0, mid: 0, high: 0 });

export function formatTime(seconds) {
  const value = Math.floor(clamp(seconds, 0, Number.MAX_SAFE_INTEGER));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

/** Wrap `load` (url → promise) so `idle` runs each time every load it started has really
 *  finished, timed out on the caller's side or not: the Draco decoder's workers are freed only
 *  after the last decode, even one that ends after the scene gave up waiting. */
export function trackLoads(load, idle) {
  let running = 0;
  const finished = () => { if (--running === 0) idle(); };
  return (url) => {
    running++;
    const work = load(url);
    work.then(finished, finished);
    return work;
  };
}
