// Fog cards and the moonbeam: cheap additive layers instead of volumetric fog. The cards
// are blue-teal; nearby lights (the glow under Titania, fireflies, lightning) warm or cool them.
import { CAMERA_XZ, random } from './random.js';

// Cards allocated once; Rust (rust/src/quality.rs) says how many draw.
export const FOG_CARD_MAX = 36;
// No card may stand between Titania (at the origin) and any camera the arc and the nudge can
// reach (rust/src/camera.rs: ARC 0.16 + NUDGE_AZIMUTH 0.5 rad around the composed azimuth, out
// to DISTANCE_MAX 9 m x PULL_BACK 1.35 on portrait screens = 12.15 m).
const KEEP_OUT = { azimuth: 0.7, radius: 12.5, margin: 0.3 /* about half of Titania's width */ };

/** True if a card of `width` centred at (x, z) would cover Titania from some camera. */
export function inKeepOut(x, z, width) {
  const radius = Math.hypot(x, z);
  if (radius > KEEP_OUT.radius) return false;
  const camera = Math.atan2(CAMERA_XZ[0], CAMERA_XZ[1]);
  const apart = Math.abs(((Math.atan2(x, z) - camera + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  // Angle to the nearest sight line; at 90 degrees or more the card is level with or behind her.
  const beyond = Math.max(0, apart - KEEP_OUT.azimuth);
  return beyond < Math.PI / 2 && radius * Math.sin(beyond) < width / 2 + KEEP_OUT.margin;
}

const FOG_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vSeed;
  void main() {
    vUv = uv;
    vec4 center = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec2 size = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
    // Face the camera around the vertical axis: offset along the camera's right vector.
    vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
    vWorld = center.xyz + right * position.x * size.x + vec3(0.0, position.y * size.y, 0.0);
    vSeed = center.x * 0.37 + center.z * 0.71;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;
const FOG_FRAGMENT = /* glsl */ `
  uniform float uTime, uDensity, uGlow;
  uniform vec3 uFogColor;
  uniform vec3 uLightPos[LIGHTS];
  uniform vec3 uLightColor[LIGHTS];
  uniform float uLightIntensity[LIGHTS];
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vSeed;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    float edge = 1.0 - smoothstep(0.1, 0.5, length((vUv - 0.5) * vec2(1.0, 1.6)));
    float n = 0.6 * noise(vUv * vec2(3.0, 1.5) + vec2(uTime * 0.03 + vSeed, vSeed)) + 0.4 * noise(vUv * 7.0 - uTime * 0.02);
    vec3 light = uFogColor * uGlow;
    for (int i = 0; i < LIGHTS; i++) {
      float d = distance(vWorld, uLightPos[i]);
      light += uLightColor[i] * uLightIntensity[i] / (1.0 + 8.0 * d * d);
    }
    gl_FragColor = vec4(light * edge * n * uDensity, 1.0); // additive: colour already weighted
  }
`;

export function createFogCards(THREE, { lights, seed = 427 }) {
  const next = random(seed + 1);
  const max = FOG_CARD_MAX;
  const uniforms = {
    uTime: { value: 0 }, uDensity: { value: 0 }, uGlow: { value: 0 }, uFogColor: { value: new THREE.Color('#5f8fa8') },
    uLightPos: { value: lights.map(() => new THREE.Vector3()) },
    uLightColor: { value: lights.map(() => new THREE.Color()) },
    uLightIntensity: { value: lights.map(() => 0) },
  };
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms, defines: { LIGHTS: lights.length }, vertexShader: FOG_VERTEX, fragmentShader: FOG_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }), max);
  mesh.name = 'FogCards';
  mesh.frustumCulled = false; // the shader moves vertices; the CPU bounds are wrong
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < max;) {
    // Squared draw: more cards in the middle distance (3-9 m) than at the rim.
    const angle = next() * Math.PI * 2, radius = 2.5 + 11 * next() ** 1.6;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    const width = 3 + next() * 4, height = 0.8 + next() * 1.0, y = 0.15 + next() * 0.95;
    if (Math.hypot(x - CAMERA_XZ[0], z - CAMERA_XZ[1]) < 2.5 || inKeepOut(x, z, width)) continue;
    mesh.setMatrixAt(i++, matrix.makeScale(width, height, 1).setPosition(x, y, z));
  }

  function update({ time, values, reducedMotion }) {
    uniforms.uTime.value = reducedMotion ? 0 : time;
    uniforms.uDensity.value = values.fogCards;
    uniforms.uGlow.value = values.glow;
    lights.forEach((light, i) => {
      uniforms.uLightPos.value[i].copy(light.position);
      uniforms.uLightColor.value[i].copy(light.color);
      uniforms.uLightIntensity.value[i] = light.intensity();
    });
  }
  return { mesh, update, setCount(n) { mesh.count = Math.min(n, max); } };
}

const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-view.xyz);
    gl_Position = projectionMatrix * view;
  }
`;
const BEAM_FRAGMENT = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float along = smoothstep(0.0, 0.25, vUv.y) * (0.35 + 0.65 * vUv.y); // fades out at the ground
    float facing = pow(abs(dot(normalize(vNormal), normalize(vView))), 1.5); // soft edges
    gl_FragColor = vec4(uColor * uIntensity * along * facing * 0.25, 1.0);
  }
`;

/** One open cone from the moon's direction down onto `target`. */
export function createMoonbeam(THREE, { target, from, length = 11 }) {
  const geometry = new THREE.CylinderGeometry(0.35, 2.4, 1, 32, 1, true).translate(0, -0.5, 0); // apex at the origin
  const uniforms = { uIntensity: { value: 0.35 }, uColor: { value: new THREE.Color('#b9ccff') } };
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  mesh.name = 'Moonbeam';
  const direction = from.clone().normalize();
  mesh.position.copy(target).addScaledVector(direction, length);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction.negate());
  mesh.scale.set(1, length, 1);
  return { mesh, update({ values }) { uniforms.uIntensity.value = values.moonbeam; } };
}
