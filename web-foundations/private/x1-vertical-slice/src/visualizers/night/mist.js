// Ground mist: one wide layer just above the ground that drifts with media time. Rust gives
// the drift (values.mistDrift, metres) and the opacity (values.mistOpacity); a bolt lights
// it from its side (values.lightning).
const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const FRAGMENT = /* glsl */ `
  uniform float uDrift, uOpacity, uLightning;
  uniform vec3 uColor, uFlash;
  uniform vec2 uFrom; // ground direction toward the bolt (unit)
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
    float fade = 1.0 - smoothstep(8.0, 26.0, length(vWorld.xz)); // no hard edge at the far rim
    // The bolt lights the mist on its side and far out, not the ground at the lens.
    float r = length(vWorld.xz);
    float toward = 0.25 + 0.75 * clamp(dot(vWorld.xz / max(r, 1e-3), uFrom), 0.0, 1.0);
    float distant = 0.3 + 0.7 * smoothstep(2.0, 18.0, r);
    gl_FragColor = vec4(uColor + uFlash * uLightning * toward * distant, uOpacity * n * fade);
  }
`;

export function createMist(THREE, { from = [0, -1] } = {}) {
  const uniforms = {
    uDrift: { value: 0 }, uOpacity: { value: 0 }, uLightning: { value: 0 }, uFrom: { value: new THREE.Vector2(...from).normalize() },
    uColor: { value: new THREE.Color('#7f9fb8') }, uFlash: { value: new THREE.Color('#4a7dff') },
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
    },
  };
}
