// Cloth patch for Titania's materials: the GLB marks cloth vertices with `_cloth` (0 at the
// waist to 1 at the panel tips). The vertex shader swings them backwards and outwards.
const CLOTH = /* glsl */ `
  float hang = _cloth * _cloth;
  vec2 side = length(position.xz) > 1e-4 ? normalize(position.xz) : vec2(0.0);
  vec3 away = normalize(vec3(side.x * 0.6, 0.0, side.y * 0.6 - 1.0)); // back (-z) and outwards
  float wave = 0.65 * sin(uTime * (1.6 + 2.4 * uWind) + position.y * 5.0 + position.x * 3.0)
             + 0.35 * sin(uTime * (2.7 + 3.0 * uWind) + position.x * 7.0 - position.z * 4.0);
  float swing = (1.0 - uReduced) * hang * (0.05 + 0.35 * uCloth + 0.15 * uStrike) * wave;
  float billow = hang * 0.1 * uCloth; // static, at most 0.1 m: all that remains with reduced motion
  transformed += away * (swing + billow);
`;

export function clothUniforms() {
  return { uTime: { value: 0 }, uCloth: { value: 0 }, uStrike: { value: 0 }, uWind: { value: 0 }, uReduced: { value: 0 } };
}

export function patchCloth(material, uniforms) {
  material.userData.cloth = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _cloth;\nuniform float uTime, uCloth, uStrike, uWind, uReduced;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CLOTH}`);
  };
  material.customProgramCacheKey = () => 'night-sanctuary-cloth';
}
