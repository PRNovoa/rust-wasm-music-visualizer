// Ground mist: one wide layer just above the ground that drifts with media time. Rust gives
// the drift (values.mistDrift, metres; faster in a storm) and the opacity (values.mistOpacity);
// large slow banks roll through it as the storm builds (values.atmosphere), a bolt lights it
// from its side (values.lightning), the aura's ripples (aura.js) warm it as they pass and the
// breath (values.breathRadius, breathStrength) parts it: a trough at its front, wider behind.
const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const FRAGMENT = /* glsl */ `
  uniform float uDrift, uOpacity, uLightning, uRoll;
  uniform vec3 uColor, uFlash, uWarm;
  uniform vec4 uRadius, uRipple, uBreath;
  uniform vec2 uFrom; // ground direction toward the bolt (unit)
  uniform vec2 uStrike; // where it lands
  varying vec3 vWorld;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = vWorld.xz * 0.18 + vec2(uDrift * 0.18, uDrift * 0.05);
    float n = 0.6 * noise(p) + 0.4 * noise(p * 2.3 - uDrift * 0.07);
    // Banks several metres wide rolling across: calm keeps them faint, a storm makes the
    // mist visibly gather and part.
    vec2 q = vWorld.xz * 0.055 + vec2(uDrift * 0.09, -uDrift * 0.04);
    float bank = noise(q) * 0.65 + noise(q * 1.9 + 4.7) * 0.35;
    n *= mix(1.0, 0.25 + 1.6 * bank, 0.35 + 0.65 * uRoll);
    float fade = 1.0 - smoothstep(8.0, 26.0, length(vWorld.xz)); // no hard edge at the far rim
    // The bolt lights the mist on its side and far out, not the ground at the lens.
    float r = length(vWorld.xz);
    float toward = 0.25 + 0.75 * clamp(dot(vWorld.xz / max(r, 1e-3), uFrom), 0.0, 1.0);
    float distant = 0.3 + 0.7 * smoothstep(2.0, 18.0, r);
    vec4 band = exp(-pow((vec4(r) - uRadius) / 0.6, vec4(2.0))) * uRipple;
    float warm = min(band.x + band.y + band.z + band.w, 0.5);
    float landing = exp(-length(vWorld.xz - uStrike) / 2.5) * 2.5; // the ground flash where it hits
    float wake = r < uBreath.x ? 1.2 : 0.6;
    float trough = 1.0 - 0.6 * uBreath.w * exp(-pow((r - uBreath.x) / wake, 2.0));
    gl_FragColor = vec4(uColor + uFlash * uLightning * (toward * distant + landing) + uWarm * warm * 2.0, uOpacity * n * fade * trough);
  }
`;

export function createMist(THREE, { from = [0, -1], strike = [0, -30], ripples } = {}) {
  const uniforms = {
    uDrift: { value: 0 }, uOpacity: { value: 0 }, uLightning: { value: 0 }, uRoll: { value: 0 }, uFrom: { value: new THREE.Vector2(...from).normalize() }, uStrike: { value: new THREE.Vector2(...strike) },
    uColor: { value: new THREE.Color('#7f9fb8') }, uFlash: { value: new THREE.Color('#4a7dff') }, uWarm: { value: new THREE.Color('#ff9a4a') },
    uRadius: ripples?.uRadius ?? { value: new THREE.Vector4() }, uRipple: ripples?.uOpacity ?? { value: new THREE.Vector4() },
    uBreath: ripples?.uBreath ?? { value: new THREE.Vector4() },
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(56, 56).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
  }));
  mesh.name = 'GroundMist';
  mesh.position.y = 0.3;
  mesh.renderOrder = 1; // after the opaque forest
  return {
    mesh,
    update({ values }) {
      uniforms.uDrift.value = values.mistDrift;
      uniforms.uOpacity.value = values.mistOpacity;
      uniforms.uLightning.value = values.lightning;
      uniforms.uRoll.value = values.atmosphere;
    },
  };
}
