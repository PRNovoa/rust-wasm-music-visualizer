// Small pure helpers. Feature extraction lives in Rust (rust/src/lib.rs, `features`).
export const clamp = (value, min = 0, max = 1) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
export const silence = () => ({ rms: 0, bass: 0, mid: 0, high: 0 });

export function formatTime(seconds) {
  const value = Math.floor(clamp(seconds, 0, Number.MAX_SAFE_INTEGER));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}
