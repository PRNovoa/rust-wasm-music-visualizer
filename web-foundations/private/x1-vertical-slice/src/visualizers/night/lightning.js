// Lightning at the far side of the clearing: a branched bolt (a white-blue core in a blue halo)
// striking the ground behind Titania's right, one directional light from the same place and a
// glow where it lands (mist.js), so the trees, the mist and Titania's rim light up from where
// the bolt is instead of the whole foreground turning blue.
// No sky is open above the clearing from the composed camera: the crowns fill the top of every
// letterboxed frame, and a bolt in the sky stayed hidden even as a background layer (Task 12e
// ray probe and captures). (4, -4) is the one ground point every composed pose sees, in 16:9
// and in a portrait screen, between the right-hand hero trees; the strike lands there,
// depth-tested: the trees in front cover it. A portrait frame shows its upper branches only. One fixed authored shape; no per-frame geometry.
// Task 12d's policy puts the full scene first: the light costs every forest shader (~3.5 fps on
// the Intel UHD as a PointLight in Task 12), accepted for a plausible source direction.
// Rust decides when and how bright (values.lightning, 0..1); this file only copies the value.
import { groundHeight } from './forest.js';
import { random } from './random.js';

const COLOR = '#4a7dff';
// Where the bolt strikes (x, z) and the light comes from: above the strike (Designed).
export const STRIKE = [4, -4];
export const LIGHTNING_FROM = [STRIKE[0], 9, STRIKE[1]];
// The bolt's quad, standing on the strike and facing the clearing (Designed).
const BOLT = { width: 7, height: 18 };
const LIGHT = 3.2; // directional intensity at a full bolt (Designed)
const SEGMENTS = 28;
const SEED = 1931;

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// Distance to the bolt's segments: a crisp core and a wide halo (bloom softens it further).
const FRAGMENT = /* glsl */ `
  uniform float uLevel, uAspect;
  uniform vec3 uColor, uCore;
  uniform vec4 uSegments[${SEGMENTS}];
  uniform float uWidths[${SEGMENTS}];
  varying vec2 vUv;
  void main() {
    vec2 p = vec2(vUv.x * uAspect, vUv.y);
    float core = 0.0, halo = 0.0;
    for (int i = 0; i < ${SEGMENTS}; i++) {
      vec2 a = uSegments[i].xy * vec2(uAspect, 1.0), b = uSegments[i].zw * vec2(uAspect, 1.0);
      vec2 ab = b - a;
      float d = length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0));
      float w = uWidths[i];
      core = max(core, exp(-pow(d / (0.006 * w + 1e-6), 2.0)));
      halo = max(halo, w * exp(-d / (0.05 * w + 1e-6)));
    }
    vec3 light = uCore * core * 3.0 + uColor * halo * 1.2;
    gl_FragColor = vec4(light * uLevel, 1.0);
  }
`;

/** The authored bolt in quad space (0..1 across, 0..1 up): a jagged main path from the top
 *  to the horizon and three branches, as segments [ax, ay, bx, by] with widths. Seeded, so
 *  every bolt has the same readable shape. */
export function boltShape(seed = SEED) {
  const rand = random(seed);
  const segments = [], widths = [];
  const path = (x, y, dx, steps, fall, width, end) => {
    const points = [[x, y]];
    for (let i = 0; i < steps; i++) {
      x += dx + (rand() - 0.5) * 0.07;
      y -= fall * (0.7 + 0.6 * rand());
      points.push([Math.min(0.97, Math.max(0.03, x)), Math.max(0, y)]);
    }
    if (end) points[points.length - 1] = end;
    for (let i = 1; i < points.length; i++) {
      segments.push([...points[i - 1], ...points[i]]);
      widths.push(width * (1 - 0.35 * i / points.length));
    }
    return points;
  };
  const main = path(0.52, 1, -0.004, 13, 0.075, 1, [0.5, 0]); // lands at the quad's foot
  path(...main[4], 0.025, 5, 0.06, 0.55);
  path(...main[7], -0.03, 4, 0.06, 0.5);
  path(...main[10], 0.025, 3, 0.05, 0.4);
  while (segments.length < SEGMENTS) { segments.push([0, 0, 0, 0]); widths.push(0); }
  return { segments: segments.slice(0, SEGMENTS), widths: widths.slice(0, SEGMENTS) };
}

export function createLightning(THREE) {
  const shape = boltShape();
  const uniforms = {
    uLevel: { value: 0 }, uAspect: { value: BOLT.width / BOLT.height },
    uColor: { value: new THREE.Color(COLOR) }, uCore: { value: new THREE.Color('#dfe8ff') },
    uSegments: { value: shape.segments.map((s) => new THREE.Vector4(...s)) }, uWidths: { value: shape.widths },
  };
  const bolt = new THREE.Mesh(new THREE.PlaneGeometry(BOLT.width, BOLT.height), new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  bolt.name = 'LightningBolt';
  // Its foot (the main path's end) on the ground at the strike, where the mist glows.
  bolt.position.set(STRIKE[0], groundHeight(...STRIKE) + BOLT.height / 2, STRIKE[1]);
  bolt.lookAt(0, bolt.position.y, 0); // faces the clearing
  bolt.visible = false;
  const light = new THREE.DirectionalLight(COLOR, 0);
  light.name = 'LightningLight';
  light.position.set(...LIGHTNING_FROM); // its target stays at the origin, Titania
  // The fog cards read this like the firefly lights.
  const fogLight = { position: new THREE.Vector3(...LIGHTNING_FROM), color: uniforms.uColor.value, intensity: () => uniforms.uLevel.value * 0.9 };
  return {
    objects: [bolt, light, light.target],
    fogLight,
    // Reduced motion: Rust's slow swell lights the scene from the strike, without the sharp bolt.
    // warm: draw the dark bolt (it adds black) during the loading reveal so its program links early.
    update(level, reducedMotion = false, warm = false) {
      uniforms.uLevel.value = level;
      bolt.visible = (level > 0.001 || warm) && !reducedMotion;
      light.intensity = LIGHT * level;
    },
  };
}
