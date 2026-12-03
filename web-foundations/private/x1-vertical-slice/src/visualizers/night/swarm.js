// Thin wrapper over the Rust `Swarm` (rust/src/swarm.rs): one call per frame returns views of
// the instance matrices, colours and the four fog lights in Wasm memory.
export const SWARM_MAX = 300;
const LIGHTS = 4;

export function createSwarm(exports, { seed = 427 } = {}) {
  let pointer = exports.swarm_new(seed);
  function step({ time, fireflies, tension, reducedMotion, count }) {
    if (!pointer) throw Error('Swarm is disposed');
    const at = exports.swarm_step(pointer, time, fireflies, tension, reducedMotion ? 1 : 0, count);
    // A fresh view each frame: memory.buffer changes if Wasm memory ever grows.
    const out = new Float32Array(exports.memory.buffer, at, SWARM_MAX * 19 + LIGHTS * 4);
    return { matrices: out.subarray(0, SWARM_MAX * 16), colors: out.subarray(SWARM_MAX * 16, SWARM_MAX * 19), lights: out.subarray(SWARM_MAX * 19) };
  }
  return {
    step,
    dispose() {
      if (!pointer) return;
      exports.swarm_free(pointer);
      pointer = 0;
    },
  };
}
