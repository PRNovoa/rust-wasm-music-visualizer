// Lightning far behind the forest: a tall, narrow blue streak (an emissive card) and one
// directional light from the streak's side, so the trees, the mist and Titania's rim light up
// from where the bolt is instead of the whole foreground turning blue. Task 12d's policy puts
// the full scene first: this light costs every forest shader (~3.5 fps on the Intel UHD as a
// PointLight in Task 12), accepted for a plausible source direction (Task 12c).
// Rust decides when and how bright (values.lightning, 0..1); this file only copies the value.
const COLOR = '#4a7dff';
export const LIGHTNING_FROM = [7, 11, -30];
const STREAK = { width: 1.4, height: 24 };
const LIGHT = 3.2; // directional intensity at a full bolt (Designed)

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// A jagged bright core that fades to the sides and the ends.
const FRAGMENT = /* glsl */ `
  uniform float uLevel;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float bend = 0.12 * sin(vUv.y * 23.0) + 0.06 * sin(vUv.y * 61.0 + 1.3);
    float core = exp(-pow((vUv.x - 0.5 - bend) * 14.0, 2.0));
    float ends = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y));
    gl_FragColor = vec4(uColor * uLevel * (core * 2.5 + 0.15) * ends, 1.0);
  }
`;

export function createLightning(THREE) {
  const uniforms = { uLevel: { value: 0 }, uColor: { value: new THREE.Color(COLOR) } };
  const streak = new THREE.Mesh(new THREE.PlaneGeometry(STREAK.width, STREAK.height), new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  streak.name = 'LightningStreak';
  streak.position.set(LIGHTNING_FROM[0], STREAK.height / 2 - 1, LIGHTNING_FROM[2]);
  streak.visible = false;
  const light = new THREE.DirectionalLight(COLOR, 0);
  light.name = 'LightningLight';
  light.position.set(...LIGHTNING_FROM); // its target stays at the origin, Titania
  // The fog cards read this like the firefly lights.
  const fogLight = { position: new THREE.Vector3(...LIGHTNING_FROM), color: uniforms.uColor.value, intensity: () => uniforms.uLevel.value * 0.9 };
  return {
    objects: [streak, light, light.target],
    fogLight,
    update(level) {
      uniforms.uLevel.value = level;
      streak.visible = level > 0.001;
      light.intensity = LIGHT * level;
    },
  };
}
