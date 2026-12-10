// Cloth patch for Titania's materials: the GLB marks cloth vertices with `_cloth` (0 at the
// waist to 1 at the panel tips). The vertex shader swings them backwards and outwards in
// slow, long waves: the cloth billows with the storm, it never snaps on a hit. The wave clock
// is Rust's integrated values.clothPhase (whole harmonics, so its wrap at 2 pi is seamless).
// The fragment shader lights her from her own body (Task 12f): warm gold at the hands, the
// camera-side shoulder and the cloth tips, brightest at the silhouette, broken into patches,
// scaled by Rust's values.auraOpacity and values.flare. Never the face: the anchors keep clear
// of everything above NECK_Y (test/assets.test.mjs checks the shipped mesh).
const CLOTH = /* glsl */ `
  float hang = _cloth * _cloth;
  vec2 side = length(position.xz) > 1e-4 ? normalize(position.xz) : vec2(0.0);
  vec3 away = normalize(vec3(side.x * 0.6, 0.0, side.y * 0.6 - 1.0)); // back (-z) and outwards
  float wave = 0.7 * sin(uPhase + position.y * 3.0 + position.x * 2.0)
             + 0.3 * sin(2.0 * uPhase + position.x * 4.5 - position.z * 2.5);
  float swing = (1.0 - uReduced) * hang * (0.04 + 0.34 * uCloth) * wave;
  float billow = hang * 0.1 * uCloth; // static, at most 0.1 m: all that remains with reduced motion
  transformed += away * (swing + billow);
  vBody = transformed;
  vCloth = _cloth;
`;
const LIGHT_HEAD = /* glsl */ `
  uniform float uAura, uFlare;
  uniform vec3 uGold;
  uniform vec4 uAnchors[3];
  varying vec3 vBody;
  varying float vCloth;
`;
const LIGHT = /* glsl */ `
  {
    float mask = smoothstep(0.7, 1.0, vCloth); // the cloth tips
    for (int i = 0; i < 3; i++) {
      float d = length(vBody - uAnchors[i].xyz);
      mask = max(mask, 1.0 - smoothstep(0.5 * uAnchors[i].w, uAnchors[i].w, d));
    }
    // Cellular gaps: patches of light, never a closed contour.
    float gap = step(0.35, fract(sin(dot(floor(vBody * 9.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453));
    float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
    totalEmissiveRadiance += uGold * mask * gap * rim * (2.2 * uAura + 3.0 * uFlare);
  }
`;
const GOLD = '#ffb347';
// The NECK_Y plane and the anchors, in Titania's local space (metres, origin at the pelvis),
// measured from the vertices of public/models/titania-2k.glb (Task 12f Step 1: hand clusters
// centred at (+-0.47, -0.09, 0.375); the camera faces her -x side, whose shoulder centres at
// (-0.25, 0.66, -0.09); the neck narrows to 0.19 m wide at y 0.76, the chin starts at 0.78).
export const NECK_Y = 0.76;
// [x, y, z, radius]: left hand, right hand, camera-side shoulder.
export const AURA_ANCHORS = [[-0.46, -0.08, 0.37, 0.13], [0.46, -0.08, 0.37, 0.13], [-0.28, 0.62, -0.06, 0.09]];

export function clothUniforms(THREE) {
  return {
    uPhase: { value: 0 }, uCloth: { value: 0 }, uReduced: { value: 0 },
    uAura: { value: 0 }, uFlare: { value: 0 }, uGold: { value: new THREE.Color(GOLD) },
    uAnchors: { value: AURA_ANCHORS.map((a) => new THREE.Vector4(...a)) },
  };
}

/** Patch `material` (one of Titania's, or her shadow's depth material) with the cloth motion;
 *  a lit material also gets the body light. */
export function patchCloth(material, uniforms) {
  material.userData.cloth = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _cloth;\nuniform float uPhase, uCloth, uReduced;\nvarying vec3 vBody;\nvarying float vCloth;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CLOTH}`);
    if (shader.fragmentShader.includes('#include <emissivemap_fragment>')) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${LIGHT_HEAD}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LIGHT}`);
    }
  };
  material.customProgramCacheKey = () => 'night-sanctuary-cloth';
}
