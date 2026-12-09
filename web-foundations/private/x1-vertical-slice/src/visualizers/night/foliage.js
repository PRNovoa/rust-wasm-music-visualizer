// The living forest: one material patch owner for the trees and plants. Rust gives the wind
// (values.windPhase, windStrength, flutterPhase), the phrase light (values.emissive) and the aura's ripples
// (aura.js `ripples`: the same rings that cross the ground, the breath and the pulses' kicks);
// the vertex shader bends each tree or plant from its root exactly as rust/src/foliage.rs
// `bend` + `push` + `kick`, and the glowing flora lights up warm as a ring reaches it.
// Ground, rock and the far cards are never patched.
const SKIP = new Set(['forest_floor', 'rock_moss_set_01', 'far_card', 'Ground', 'Rock', 'FarCard']);
const GLOWING = 'flora_glow';
const GOLD = '#ff8f2e';
// One coherent wind direction across the clearing (x, z; Designed; foliage.rs WIND_DIR).
const WIND = [0.86, 0.5];
// Metres added to every bound: the most foliage.rs `bend` + `push` + four `kick`s + `open` move any
// plant up to TALLEST m (test/visualizer.test.mjs checks it against the Rust kernel).
export const TALLEST = 20;
export const BEND_BOUND = 3.0;
// A ring's glow on the flora (scene_effects.rs PULSE_OPACITY): the breath's at this level.
const BREATH_GLOW = 0.35;
// The reach in metres (rust/src/scene_effects.rs REACH_MIN, REACH_MAX - REACH_MIN).
const REACH_MIN = 3, REACH_SPAN = 3.5;

// Bend in the instance's (or hero tree's) model space: a world-space offset turned back into
// geometry space (rotation and uniform scale), so lighting, fog and depth all see it.
const VERTEX_HEAD = /* glsl */ `
  uniform float uWindPhase, uWindStrength, uFlutter, uHeight, uUnfurl;
  uniform vec2 uWindDir;
  uniform vec4 uBreath, uPulseAge, uPulseStrength;
  varying vec2 vRoot;
  // rust/src/foliage.rs spring, amplitude, arrival and kick, line by line.
  float foliageSpring(float tau, float tall) {
    if (tau <= 0.0) return 0.0;
    float omega = 6.283185307 / clamp(0.5 * sqrt(max(tall, 0.0)), 0.5, 2.5);
    float zeta = mix(0.45, 0.7, smoothstep(1.0, 10.0, tall));
    float root = sqrt(1.0 - zeta * zeta);
    float damped = omega * root;
    float peakT = atan(root, zeta) / damped;
    float peak = exp(-zeta * omega * peakT) * root;
    return exp(-zeta * omega * tau) * sin(damped * tau) / peak;
  }
  float foliageAmplitude(float tall) { return tall * mix(0.25, 0.04, smoothstep(1.0, 10.0, tall)); }
  float foliageArrival(float d, float end) {
    if (end <= 1.5) return 0.0;
    float r = max(min(d, end), 1.5);
    return 1.6 * (1.0 - sqrt(max(1.0 - (r - 1.5) / (end - 1.5), 0.0)));
  }
  float foliageKick(float d, float tall, float age, float strength) {
    if (strength <= 0.0 || d >= 3.5) return 0.0;
    float fade = (1.0 - smoothstep(3.0, 3.5, d)) * (1.0 - smoothstep(0.7, 1.1, age));
    float tau = age - max(d - 1.5, 0.0) / 6.0;
    return 0.25 * foliageAmplitude(tall) * strength * foliageSpring(tau, tall) * fade;
  }
`;
const VERTEX_BEND = /* glsl */ `
  {
    mat4 placed = modelMatrix;
    #ifdef USE_INSTANCING
      placed = modelMatrix * instanceMatrix;
    #endif
    vRoot = (placed * vec4(0.0, 0.0, 0.0, 1.0)).xz;
    mat3 turn = mat3(placed);
    float size = length(turn[1]);
    float tall = uHeight * size; // metres
    // rust/src/foliage.rs bend, line by line. Large crowns move ~4 % of their height, small
    // plants ~22 %; the leaves flutter on their own harmonic k of the flutter clock.
    float reach = tall * mix(0.22, 0.04, smoothstep(1.0, 10.0, tall));
    float h = clamp(position.y / uHeight, 0.0, 1.0);
    float spot = dot(vRoot, vec2(0.21, 0.13));
    float k = 1.0 + min(floor(fract(spot * 7.13) * 3.0), 2.0);
    float lean = 0.55 + 0.45 * sin(uWindPhase + spot);
    float gust = 0.18 * sin(2.0 * uWindPhase + spot * 1.7 + h * 2.0) + 0.1 * sin(3.0 * uWindPhase + spot * 2.3);
    float sway = reach * h * h * uWindStrength * (lean + gust);
    float flutter = 0.06 * min(tall, 1.5) * h * h * h * max(uWindStrength, 0.25) * sin(k * uFlutter + spot * 5.0);
    vec3 world = vec3(uWindDir.x, 0.0, uWindDir.y) * (sway + flutter);
    // The breath's push and the pulses' kicks: outward from the clearing, a damped swing from
    // when each front reaches the plant.
    float d = length(vRoot);
    float push = 0.0;
    if (uBreath.w > 0.0 && d <= uBreath.y + 0.3) {
      float band = d > uBreath.y ? 1.0 - (d - uBreath.y) / 0.3 : 1.0;
      push = foliageAmplitude(tall) * uBreath.w * foliageSpring(uBreath.z - foliageArrival(d, uBreath.y), tall) * band;
    }
    push += foliageKick(d, tall, uPulseAge.x, uPulseStrength.x) + foliageKick(d, tall, uPulseAge.y, uPulseStrength.y)
          + foliageKick(d, tall, uPulseAge.z, uPulseStrength.z) + foliageKick(d, tall, uPulseAge.w, uPulseStrength.w);
    if (d >= 1e-3) world += vec3(vRoot.x / d, 0.0, vRoot.y / d) * push * h * h;
    // rust/src/foliage.rs open: plants under 1.5 m open with the mids, rising by 0.18 x unfurl
    // x h of the point's height and spreading by 0.12 x unfurl x h from the stem.
    if (tall < 1.5) {
      vec3 rel = turn * position;
      float u = clamp(uUnfurl, 0.0, 1.0) * h;
      world += vec3(0.12 * u * rel.x, 0.18 * u * h * tall, 0.12 * u * rel.z);
    }
    transformed += transpose(turn) * world / max(size * size, 1e-6);
  }
`;
const FRAGMENT_HEAD = /* glsl */ `
  uniform vec4 uRadius, uOpacity, uBreath;
  uniform vec2 uWarmth;
  uniform vec3 uGold;
  uniform float uPhrase, uSwell, uBreathGlow, uReachRadius;
  varying vec2 vRoot;
  float wave(float d, float radius, float opacity) {
    return opacity * exp(-pow((d - radius) / 0.7, 2.0));
  }
`;
// Each plant is lit at its root's distance from the clearing centre: leaves of one plant glow
// together and near plants light before far ones.
const FRAGMENT_GLOW = /* glsl */ `
  {
    float d = length(vRoot);
    float lit = wave(d, uRadius.x, uOpacity.x) + wave(d, uRadius.y, uOpacity.y)
              + wave(d, uRadius.z, uOpacity.z) + wave(d, uRadius.w, uOpacity.w)
              + wave(d, uBreath.x, ${BREATH_GLOW} * uBreathGlow); // the breath: a fifth ring
    // Reduced motion's warmth: the flora inside its radius, a 2 m soft edge.
    float warmth = 0.5 * uWarmth.y * (1.0 - smoothstep(uWarmth.x - 2.0, uWarmth.x, d));
    // The phrase light reaches as far as the song is loud for itself (reach); beyond it the
    // flora keeps 0.35 of its glow, never black.
    float near = 1.0 - smoothstep(uReachRadius - 1.5, uReachRadius + 1.5, d);
    totalEmissiveRadiance = totalEmissiveRadiance * uPhrase * mix(0.35, 1.0, near)
      + uGold * (min(lit, 0.5) * 5.0 + uSwell + warmth);
  }
`;

// Test only (?test, foliage-probe.js): after the bend, place each instance's one vertex on its
// own pixel of a 3 x 1 float target and write its bent world position there.
const PROBE_VERTEX = /* glsl */ `
  vProbe = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  float probeX = -1.0 + (2.0 * float(gl_InstanceID) + 1.0) / 3.0;
  gl_Position = vec4(probeX + (gl_VertexID == 0 ? -0.3 : gl_VertexID == 1 ? 0.3 : 0.0), gl_VertexID == 2 ? 3.0 : -3.0, 0.0, 1.0);
`;

/** Patch one tree or plant material with the bend (and the glow if it is the flora's), reading
 *  the forest's `shared` uniforms. `height` is the plant's local height (the bend's 0..1 scale).
 *  `probe` adds the test-only readback stage (foliage-probe.js). */
export function patchFoliage(material, height, shared, { probe = false } = {}) {
  const glowing = !probe && material.name === GLOWING;
  const own = { uHeight: { value: height } };
  material.userData.foliage = shared;
  material.userData.foliageHeight = height;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BEND}`);
    if (glowing) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT_GLOW}`);
    }
    if (probe) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vProbe;')
        .replace('#include <project_vertex>', `#include <project_vertex>\n${PROBE_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vProbe;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor = vec4(vProbe, 1.0);');
    }
  };
  material.customProgramCacheKey = () => (probe ? 'night-foliage-probe' : glowing ? 'night-foliage-glow' : 'night-foliage');
  material.needsUpdate = true;
}

export function createFoliage(THREE, { ripples }) {
  const shared = {
    uWindPhase: { value: 0 }, uWindStrength: { value: 0 }, uFlutter: { value: 0 }, uWindDir: { value: new THREE.Vector2(...WIND).normalize() },
    uRadius: ripples.uRadius, uOpacity: ripples.uOpacity, uGold: { value: new THREE.Color(GOLD) },
    uBreath: ripples.uBreath, uPulseAge: ripples.uPulseAge, uPulseStrength: ripples.uPulseStrength,
    uWarmth: ripples.uWarmth, uBreathGlow: { value: 0 },
    uPhrase: { value: 1 }, uSwell: { value: 0 }, uUnfurl: { value: 0 }, uReachRadius: { value: REACH_MIN },
  };
  const patched = new Set();
  const patch = (material, height) => patchFoliage(material, height, shared);

  return {
    uniforms: shared,
    /** Patch every tree and plant material once (after layoutForest) and widen their bounds
     *  for the largest bend. Returns the patched materials. */
    apply(forest) {
      // One bend height per tree or plant (its tallest part), shared by all its parts' materials:
      // trunk and branches at the same height then move together instead of coming apart.
      // The instanced copies use their prototype's materials, so the prototypes cover them.
      const heights = new Map();
      for (const node of forest.children) {
        if (node.isInstancedMesh || SKIP.has(node.name)) continue;
        const parts = [];
        node.traverse((o) => { if (o.isMesh && !SKIP.has(o.name)) parts.push(o); });
        let tallest = 1e-3;
        for (const o of parts) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          tallest = Math.max(tallest, o.geometry.boundingBox.max.y);
        }
        for (const o of parts) {
          for (const m of [o.material].flat()) if (m && !SKIP.has(m.name)) heights.set(m, Math.max(heights.get(m) ?? 1e-3, tallest));
        }
      }
      for (const [m, height] of heights) if (!patched.has(m)) { patch(m, height); patched.add(m); }
      // Instanced meshes widen their own sphere; hero meshes (metres, scale 1) their geometry's.
      // A hidden prototype's geometry is left alone: the instances scale it by 10+.
      const widened = new Set();
      forest.traverse((o) => {
        if (!o.isMesh || ![o.material].flat().some((m) => patched.has(m))) return;
        if (o.isInstancedMesh) {
          if (!o.boundingSphere) o.computeBoundingSphere();
          o.boundingSphere.radius += BEND_BOUND;
          return;
        }
        let shown = o.visible;
        o.traverseAncestors((a) => { shown &&= a.visible; });
        if (!shown || widened.has(o.geometry)) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        o.geometry.boundingSphere.radius += BEND_BOUND;
        widened.add(o.geometry);
      });
      return [...patched];
    },
    // Phrase light around 1 at a mid glow (values.emissive 0.375..1.5 -> 0.8..1.4). With reduced
    // motion no ring travels: Rust's slow swell (values.strike) warms the flora instead.
    update({ values, reducedMotion }) {
      shared.uWindPhase.value = values.windPhase;
      shared.uWindStrength.value = values.windStrength;
      shared.uFlutter.value = values.flutterPhase;
      shared.uPhrase.value = 0.6 + 0.4 * values.emissive / 0.75;
      shared.uSwell.value = reducedMotion ? 0.8 * values.strike : 0;
      // The breath's ring at full strength; none while reduced (the warmth shows instead).
      shared.uBreathGlow.value = reducedMotion ? 0 : values.breathStrength;
      shared.uUnfurl.value = values.unfurl; // Rust holds it while reduced
      shared.uReachRadius.value = REACH_MIN + REACH_SPAN * values.reach;
    },
  };
}
