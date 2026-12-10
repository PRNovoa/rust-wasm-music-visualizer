// Thin wrapper over the Rust `Swarm` (rust/src/swarm.rs). Each frame JS copies Signal's values
// into the swarm's input buffer (by OUTPUT name) and one call returns views of the firefly
// matrices, colours, the four fog lights and the motes in Wasm memory. Three lifecycle calls:
// reseed (Reset, a new song), perches (forest loaded) and pose (Titania loaded).
import { OUTPUT } from '../../signal.js';

export const SWARM_MAX = 300;
export const MOTE_MAX = 196; // 160 pollen + 3 wisps x 12 points
const LIGHTS = 4;
const MOTES_AT = SWARM_MAX * 19 + LIGHTS * 4;
const LENGTH = MOTES_AT + MOTE_MAX * 19 + 1;
export const PERCH_ROW = 8;
export const SWARM_EXPORTS = ['swarm_new', 'swarm_free', 'swarm_values', 'swarm_step', 'swarm_reseed', 'swarm_clear_transients',
  'swarm_perch_input', 'swarm_perch_commit', 'swarm_anchor_input', 'swarm_set_pose', 'swarm_count'];

/** `fallback`: where the anchors sit until `pose` (the clearing centre above the rock). */
export function createSwarm(exports, { seed = 427, fallback = [0, 1.55, 0] } = {}) {
  let pointer = exports.swarm_new(seed, ...fallback);
  const live = () => { if (!pointer) throw Error('Swarm is disposed'); };
  // A fresh view per call: memory.buffer changes if Wasm memory ever grows.
  const view = (at, length) => new Float32Array(exports.memory.buffer, at, length);

  /** One frame. `stepped`: the host stepped Signal this frame (else nothing moves). */
  function step({ values, stepped, reducedMotion, count }) {
    live();
    const input = view(exports.swarm_values(pointer), OUTPUT.length);
    for (let i = 0; i < OUTPUT.length; i++) input[i] = values?.[OUTPUT[i]] ?? values?.features?.[OUTPUT[i]] ?? 0;
    const out = view(exports.swarm_step(pointer, stepped ? 1 : 0, reducedMotion ? 1 : 0, count), LENGTH);
    return {
      matrices: out.subarray(0, SWARM_MAX * 16), colors: out.subarray(SWARM_MAX * 16, SWARM_MAX * 19),
      lights: out.subarray(SWARM_MAX * 19, MOTES_AT),
      motes: out.subarray(MOTES_AT, MOTES_AT + MOTE_MAX * 16), moteColors: out.subarray(MOTES_AT + MOTE_MAX * 16, LENGTH - 1),
      motesAlive: out[LENGTH - 1],
    };
  }
  return {
    step,
    reseed(next = seed) { live(); exports.swarm_reseed(pointer, next); },
    clearTransients() { live(); exports.swarm_clear_transients(pointer); },
    /** Diagnostics (?test): fireflies per mode and the live pollen, counted by Rust. */
    census() {
      live();
      const [flying, landing, perched, fading, spawning, current, pollen] = [0, 1, 2, 3, 4, 5, 6].map((n) => exports.swarm_count(pointer, n));
      return { flying, landing, perched, fading, spawning, current, pollen };
    },
    /** Perch candidates, PERCH_ROW floats each; returns how many Rust kept. */
    perches(rows) {
      live();
      const n = Math.floor(rows.length / PERCH_ROW);
      const at = exports.swarm_perch_input(pointer, n);
      if (at) view(at, n * PERCH_ROW).set(rows.subarray(0, n * PERCH_ROW));
      return exports.swarm_perch_commit(pointer, at ? n : 0);
    },
    /** Titania's base position and rotation (Euler XYZ) and her three anchors [x, y, z, r]. */
    pose(base, rotation, anchors) {
      live();
      view(exports.swarm_anchor_input(pointer), 12).set(anchors.flat());
      exports.swarm_set_pose(pointer, ...base, ...rotation);
    },
    dispose() {
      if (!pointer) return;
      exports.swarm_free(pointer);
      pointer = 0;
    },
  };
}
