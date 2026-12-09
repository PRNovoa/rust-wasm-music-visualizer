// The living forest: one material patch owner for the trees and plants. Rust gives the wind
// (values.windPhase, windStrength), the phrase light (values.emissive) and the aura's ripples
// (aura.js `ripples`: the same rings that cross the ground); the vertex shader bends each
// tree or plant from its root, and the glowing flora lights up warm as a ring reaches it.
// Ground, rock and the far cards are never patched.
const SKIP = new Set(['forest_floor', 'rock_moss_set_01', 'far_card', 'Ground', 'Rock', 'FarCard']);
const GLOWING = 'flora_glow';
const GOLD = '#ff8f2e';
// One coherent wind direction across the clearing (x, z; Designed).
const WIND = [0.86, 0.5];
// Metres added to every bound: the largest crown bend is 0.022 x 19 m ~ 0.42 m.
const BEND_BOUND = 0.5;

// Bend in the instance's (or hero tree's) model space: a world-space offset turned back into
// geometry space (rotation and uniform scale), so lighting, fog and depth all see it.
const VERTEX_HEAD = /* glsl */ `
  uniform float uWindPhase, uWindStrength, uHeight;
  uniform vec2 uWindDir;
  varying vec2 vRoot;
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
    // Large crowns move ~2 % of their height, small plants ~16 %.
    float reach = tall * mix(0.16, 0.022, smoothstep(1.0, 10.0, tall));
    float h = clamp(position.y / uHeight, 0.0, 1.0);
    float spot = dot(vRoot, vec2(0.21, 0.13));
    float lean = 0.55 + 0.45 * sin(uWindPhase + spot);
    float flutter = 0.18 * sin(2.0 * uWindPhase + spot * 1.7 + h * 2.0) + 0.1 * sin(3.0 * uWindPhase + spot * 2.3);
    vec3 world = vec3(uWindDir.x, 0.0, uWindDir.y) * reach * h * h * uWindStrength * (lean + flutter);
    transformed += transpose(turn) * world / max(size * size, 1e-6);
  }
`;
const FRAGMENT_HEAD = /* glsl */ `
  uniform vec4 uRadius, uOpacity;
  uniform vec3 uGold;
  uniform float uPhrase, uSwell;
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
              + wave(d, uRadius.z, uOpacity.z) + wave(d, uRadius.w, uOpacity.w);
    totalEmissiveRadiance = totalEmissiveRadiance * uPhrase + uGold * (min(lit, 0.5) * 5.0 + uSwell);
  }
`;

export function createFoliage(THREE, { ripples }) {
  const shared = {
    uWindPhase: { value: 0 }, uWindStrength: { value: 0 }, uWindDir: { value: new THREE.Vector2(...WIND).normalize() },
    uRadius: ripples.uRadius, uOpacity: ripples.uOpacity, uGold: { value: new THREE.Color(GOLD) },
    uPhrase: { value: 1 }, uSwell: { value: 0 },
  };
  const patched = new Set();

  function patch(material, height) {
    const glowing = material.name === GLOWING;
    const own = { uHeight: { value: height } };
    material.userData.foliage = shared;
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
    };
    material.customProgramCacheKey = () => (glowing ? 'night-foliage-glow' : 'night-foliage');
    material.needsUpdate = true;
  }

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
      shared.uPhrase.value = 0.6 + 0.4 * values.emissive / 0.75;
      shared.uSwell.value = reducedMotion ? 0.8 * values.strike : 0;
    },
  };
}
