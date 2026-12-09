// The bass ripples: a ground disc around the rock whose shader draws Rust's four travelling
// rings (values.pulseRadius0..3, pulseOpacity0..3; rust/src/scene_effects.rs). One draw call,
// only while a ring travels. The same ring radii light the flora as they pass (foliage.js).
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
// Each ring is a soft band at its radius with a slight wobble, so it reads as energy on the
// ground rather than a drawn circle.
const DISC_FRAGMENT = /* glsl */ `
  uniform vec4 uRadius, uOpacity;
  uniform vec3 uGold;
  varying vec2 vGround;
  float ring(float d, float radius, float opacity) {
    float width = 0.28 + 0.06 * radius;
    return opacity * exp(-pow((d - radius) / width, 2.0));
  }
  void main() {
    float d = length(vGround);
    d += 0.1 * sin(atan(vGround.y, vGround.x) * 7.0 + d * 1.7);
    float a = ring(d, uRadius.x, uOpacity.x) + ring(d, uRadius.y, uOpacity.y)
            + ring(d, uRadius.z, uOpacity.z) + ring(d, uRadius.w, uOpacity.w);
    a = min(a, 0.6) * smoothstep(${DISC.inner.toFixed(2)}, ${(DISC.inner + 0.25).toFixed(2)}, length(vGround));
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
  const discUniforms = { uRadius: { value: new THREE.Vector4() }, uOpacity: { value: new THREE.Vector4() }, uGold: { value: new THREE.Color(GOLD) } };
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
        lit ||= opacity > 0;
      }
      ground.visible = lit || warm; // no draw while no ripple travels
    },
    /** The ripple uniforms foliage.js reads to light the flora as each ring passes. */
    ripples: discUniforms,
  };
}
