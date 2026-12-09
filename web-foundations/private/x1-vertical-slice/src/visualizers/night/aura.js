// The bass ripples: a ground disc around the rock whose shader draws Rust's four travelling
// rings (values.pulseRadius0..3, pulseOpacity0..3; rust/src/scene_effects.rs) and the breath
// as a fifth, fainter ring with a sharp front and a wide wake (values.breathRadius,
// breathStrength). Every ring shows in patches, not as a drawn circle. With reduced motion
// the rings stay dark and a gesture's slow warmth (values.warmRadius, warmLevel) spreads
// instead. One draw call, only while something is lit. These uniforms are shared: the flora
// glows and bends with them (foliage.js), the mist parts for the breath (mist.js).
// Titania's own light is in her cloth shader (cloth.js), not a shell around her (Task 12f).
import { groundHeight } from './forest.js';

const GOLD = '#ffb35c';
const PULSES = 4;
// The ground disc: from just outside the rock to past the farthest ripple (RIPPLE_REACH 6.5 m).
const DISC = { inner: 1.35, outer: 7.4, lift: 0.04 };

const DISC_VERTEX = /* glsl */ `
  varying vec2 vGround;
  void main() {
    vGround = (modelMatrix * vec4(position, 1.0)).xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
// The ground rings are a trace of the energy, not a drawn line: the disc peaks at DISC_PEAK,
// 0.35 of a ring's former brightest (PULSE_OPACITY 0.35); every ring, the breath's too, is
// scaled by DISC_SHARE (Task 12f Step 7). The motion is in the plants and the swarm. The
// warmth (reduced motion) stays under the same peak.
const DISC_SHARE = 0.35;
export const DISC_PEAK = DISC_SHARE * 0.35;
const WARM_GLOW = 0.12;
// Each ring is a soft band at its radius with a slight wobble, shown in patches (a cellular
// mask over 0.45), so it reads as energy on the ground rather than a drawn circle.
const DISC_FRAGMENT = /* glsl */ `
  uniform vec4 uRadius, uOpacity, uBreath;
  uniform vec2 uWarmth;
  uniform float uBreathGlow;
  uniform vec3 uGold;
  varying vec2 vGround;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float ring(float d, float radius, float opacity) {
    float width = 0.28 + 0.06 * radius;
    return opacity * exp(-pow((d - radius) / width, 2.0));
  }
  void main() {
    float d = length(vGround);
    d += 0.1 * sin(atan(vGround.y, vGround.x) * 7.0 + d * 1.7);
    float a = ring(d, uRadius.x, uOpacity.x) + ring(d, uRadius.y, uOpacity.y)
            + ring(d, uRadius.z, uOpacity.z) + ring(d, uRadius.w, uOpacity.w);
    // The breath: a sharp leading edge, a wake three times as wide behind it.
    float lead = 0.25 + 0.04 * uBreath.x;
    float width = d > uBreath.x ? lead : 3.0 * lead;
    a += uBreathGlow * exp(-pow((d - uBreath.x) / width, 2.0));
    a = ${DISC_SHARE} * min(a, 0.35) * smoothstep(0.45, 0.55, noise(vGround * 1.4));
    // Reduced motion's warmth: everything inside its radius, a 2 m soft edge, no line.
    a += ${WARM_GLOW} * uWarmth.y * (1.0 - smoothstep(uWarmth.x - 2.0, uWarmth.x, d));
    a = min(a, ${DISC_PEAK.toFixed(4)}) * smoothstep(${DISC.inner.toFixed(2)}, ${(DISC.inner + 0.25).toFixed(2)}, length(vGround));
    gl_FragColor = vec4(uGold, a);
  }
`;

/** The disc around the rock, its vertices on the ground (forest.js `groundHeight`). */
function groundDisc(THREE) {
  const geometry = new THREE.RingGeometry(DISC.inner, DISC.outer, 96, 24).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)) + DISC.lift);
  geometry.computeBoundingSphere();
  return geometry;
}

export function createAura(THREE) {
  const discUniforms = {
    uRadius: { value: new THREE.Vector4() }, uOpacity: { value: new THREE.Vector4() }, uGold: { value: new THREE.Color(GOLD) },
    // The breath (radius, end, age, strength) and the pulses' ages and strengths: the plants'
    // push and kicks (foliage.js) and the mist's trough read them, held while reduced.
    uBreath: { value: new THREE.Vector4() }, uPulseAge: { value: new THREE.Vector4() }, uPulseStrength: { value: new THREE.Vector4() },
    // Light only: the breath's ring (0 while reduced) and the warmth (radius, level).
    uBreathGlow: { value: 0 }, uWarmth: { value: new THREE.Vector2() },
  };
  const ground = new THREE.Mesh(groundDisc(THREE), new THREE.ShaderMaterial({
    uniforms: discUniforms, vertexShader: DISC_VERTEX, fragmentShader: DISC_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  ground.name = 'AuraRipples';
  ground.renderOrder = 2; // after the mist (1)
  ground.visible = false;

  return {
    objects: [ground],
    // Reduced motion draws no travelling ripple, even one held by a pause from before the switch.
    // warm: draw the unlit disc anyway (fully transparent) so its program links and its buffers
    // upload during the loading reveal, not on the song's first hit.
    update({ values, reducedMotion = false, warm = false }) {
      let lit = false;
      for (let i = 0; i < PULSES; i++) {
        const opacity = reducedMotion ? 0 : values[`pulseOpacity${i}`];
        discUniforms.uRadius.value.setComponent(i, values[`pulseRadius${i}`]);
        discUniforms.uOpacity.value.setComponent(i, opacity);
        discUniforms.uPulseAge.value.setComponent(i, values[`pulseAge${i}`]);
        discUniforms.uPulseStrength.value.setComponent(i, values[`pulseStrength${i}`]);
        lit ||= opacity > 0;
      }
      discUniforms.uBreath.value.set(values.breathRadius, values.breathEnd, values.breathAge, values.breathStrength);
      // The breath at an ordinary ring's brightest (the disc scales every ring by DISC_SHARE).
      discUniforms.uBreathGlow.value = reducedMotion ? 0 : 0.35 * values.breathStrength;
      discUniforms.uWarmth.value.set(values.warmRadius, values.warmLevel);
      lit ||= discUniforms.uBreathGlow.value > 0 || values.warmLevel > 0;
      ground.visible = lit || warm; // no draw while nothing is lit
    },
    /** The shared uniforms: the flora lights and bends with them (foliage.js), the mist parts
     *  for the breath (mist.js). */
    ripples: discUniforms,
  };
}
