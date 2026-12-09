// Titania's bass aura: a soft shell fitted to her body, four outward pulse shells (one
// InstancedMesh) and a ground disc around the rock whose shader draws the four travelling
// ripples. Three draw calls. Rust decides every size and brightness (values.auraScale,
// auraOpacity, pulseScale0..3, pulseRadius0..3, pulseOpacity0..3; rust/src/scene_effects.rs);
// this file copies them. The same ripple radii light the flora as they pass (foliage.js).
import { groundHeight } from './forest.js';

const GOLD = '#ffb35c', TEAL = '#5fd6c8';
const PULSES = 4;
// The ground disc: from just outside the rock to past the farthest ripple (RIPPLE_REACH 6.5 m).
const DISC = { inner: 1.35, outer: 7.4, lift: 0.04 };

const SHELL_VERTEX = /* glsl */ `
  varying vec3 vNormal, vView;
  varying float vOpacity;
  uniform float uOpacity;
  void main() {
    vec4 local = vec4(position, 1.0);
    vec3 n = normal;
    vOpacity = uOpacity;
    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
      mat3 m = mat3(instanceMatrix); // scaled unequally: the normal needs the inverse transpose
      n = m * (n / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));
      vOpacity = instanceColor.r; // each pulse's opacity
    #endif
    vec4 mv = modelViewMatrix * local;
    vNormal = normalize(normalMatrix * n);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
// A faint interior and a soft glowing band just inside the silhouette (no hard outline), warm
// inside and teal outwards: Titania stays readable through it.
const SHELL_FRAGMENT = /* glsl */ `
  uniform vec3 uGold, uTeal;
  uniform float uInterior;
  varying vec3 vNormal, vView;
  varying float vOpacity;
  void main() {
    float f = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
    float edge = smoothstep(0.15, 0.75, f) * (1.0 - smoothstep(0.82, 1.0, f));
    vec3 color = mix(uGold, uTeal, smoothstep(0.4, 0.95, f));
    gl_FragColor = vec4(color, vOpacity * (uInterior + (1.0 - uInterior) * edge));
  }
`;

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

function shellMaterial(THREE, interior) {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uInterior: { value: interior }, uGold: { value: new THREE.Color(GOLD) }, uTeal: { value: new THREE.Color(TEAL) } },
    vertexShader: SHELL_VERTEX, fragmentShader: SHELL_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

/** The disc around the rock, its vertices on the ground (forest.js `groundHeight`). */
function groundDisc(THREE) {
  const geometry = new THREE.RingGeometry(DISC.inner, DISC.outer, 96, 24).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)) + DISC.lift);
  geometry.computeBoundingSphere();
  return geometry;
}

export function createAura(THREE) {
  const anchor = new THREE.Group();
  anchor.name = 'TitaniaAura';
  anchor.visible = false; // until Titania's bounds are known: never an aura at the origin
  const half = new THREE.Vector3(1, 1, 1);
  const offset = new THREE.Vector3();

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), shellMaterial(THREE, 0.04));
  body.name = 'AuraBody';
  const shells = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 48, 32), shellMaterial(THREE, 0), PULSES);
  shells.name = 'AuraPulses';
  const tint = new THREE.Color(0, 0, 0), scale = new THREE.Matrix4();
  for (let i = 0; i < PULSES; i++) { shells.setMatrixAt(i, scale); shells.setColorAt(i, tint); }
  shells.frustumCulled = false; // four scaled copies of a unit sphere around the anchor
  anchor.add(body, shells);

  const discUniforms = { uRadius: { value: new THREE.Vector4() }, uOpacity: { value: new THREE.Vector4() }, uGold: { value: new THREE.Color(GOLD) } };
  const ground = new THREE.Mesh(groundDisc(THREE), new THREE.ShaderMaterial({
    uniforms: discUniforms, vertexShader: DISC_VERTEX, fragmentShader: DISC_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  ground.name = 'AuraRipples';
  ground.renderOrder = 2; // after the mist (1)
  ground.visible = false;

  let anchored = false;
  return {
    objects: [anchor, ground],
    /** Titania's world bounds once she is placed: the aura's centre relative to her
     *  position, and its half size. Called once per load. */
    setAnchor(box, position) {
      box.getCenter(offset).sub(position);
      box.getSize(half).multiplyScalar(0.5);
      anchored = true;
    },
    // Reduced motion draws no travelling pulse, even one held by a pause from before the switch.
    // warm: draw the unlit pulses anyway (fully transparent) so their program links and their
    // buffers upload during the loading reveal, not on the song's first hit.
    update({ values, position, reducedMotion = false, warm = false }) {
      anchor.visible = ground.visible = anchored;
      if (!anchored) return;
      anchor.position.copy(position).add(offset);
      body.scale.copy(half).multiplyScalar(values.auraScale);
      body.material.uniforms.uOpacity.value = values.auraOpacity;
      let lit = false;
      for (let i = 0; i < PULSES; i++) {
        const opacity = reducedMotion ? 0 : values[`pulseOpacity${i}`];
        const s = values[`pulseScale${i}`];
        shells.setMatrixAt(i, scale.makeScale(half.x * s, half.y * s, half.z * s));
        shells.setColorAt(i, tint.setRGB(opacity, 0, 0));
        discUniforms.uRadius.value.setComponent(i, values[`pulseRadius${i}`]);
        discUniforms.uOpacity.value.setComponent(i, opacity);
        lit ||= opacity > 0;
      }
      shells.instanceMatrix.needsUpdate = true;
      shells.instanceColor.needsUpdate = true;
      shells.visible = ground.visible = lit || warm; // no draw while no pulse travels
    },
    /** The ripple uniforms foliage.js reads to light the flora as each ring passes. */
    ripples: discUniforms,
  };
}
