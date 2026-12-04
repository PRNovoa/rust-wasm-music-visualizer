// Cloth patch for Titania's materials: the GLB marks cloth vertices with `_cloth` (0 at the
// waist to 1 at the panel tips). The vertex shader swings them backwards and outwards in
// slow, long waves: the cloth billows with the storm, it never snaps on a hit.
const CLOTH = /* glsl */ `
  float hang = _cloth * _cloth;
  vec2 side = length(position.xz) > 1e-4 ? normalize(position.xz) : vec2(0.0);
  vec3 away = normalize(vec3(side.x * 0.6, 0.0, side.y * 0.6 - 1.0)); // back (-z) and outwards
  float wave = 0.7 * sin(uTime * (0.8 + 1.1 * uWind) + position.y * 3.0 + position.x * 2.0)
             + 0.3 * sin(uTime * (1.3 + 1.4 * uWind) + position.x * 4.5 - position.z * 2.5);
  float swing = (1.0 - uReduced) * hang * (0.04 + 0.34 * uCloth) * wave;
  float billow = hang * 0.1 * uCloth; // static, at most 0.1 m: all that remains with reduced motion
  transformed += away * (swing + billow);
`;

export function clothUniforms() {
  return { uTime: { value: 0 }, uCloth: { value: 0 }, uWind: { value: 0 }, uReduced: { value: 0 } };
}

export function patchCloth(material, uniforms) {
  material.userData.cloth = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _cloth;\nuniform float uTime, uCloth, uWind, uReduced;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CLOTH}`);
  };
  material.customProgramCacheKey = () => 'night-sanctuary-cloth';
}
