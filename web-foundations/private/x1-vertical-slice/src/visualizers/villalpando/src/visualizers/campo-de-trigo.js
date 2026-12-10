// Campo de trigo de Tierra de Campos. The bass is the wind over the field, the
// loudness sends waves across it and the highs light the ears of wheat. A road
// leads to a far Villalpando, and the camera can go round the town sign: the back
// shows the name crossed out, as when you leave a town in Spain.
// The host supplies measured features and Rust-mapped values. No audio here.
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSky } from './cielo.js';
import { createPigeons } from './palomas.js';

const GROUND = -1.2; // y of the ground, chosen so the host camera sees the horizon
// One unit is about a metre, the scale of the town sign (1.7 m wide) and of the
// wheat (about 0.9 m). A two-lane country road is then 5.6 m of asphalt plus
// 0.7 m of gravel shoulder on each side.
const LANE = 3.5; // a 3.5 m lane, as on Spanish national roads
const ROAD_HALF = LANE; // centre line to the edge of the asphalt
const ROAD_EDGE = ROAD_HALF + 0.45; // centre line to the outer edge of the narrow dirt shoulder
// The road runs along z at this x. Traffic to Villalpando drives towards -z, so in
// Spain its right-hand side is +x: the town sign and the traffic signs stand there.
const ROAD_X = -4.3;
// The road from Villamayor de Campos (behind the camera) to Villalpando (ahead).
const TOWN_Z = -78; // Villalpando: far down the road, small on the horizon
const TOWN_SCALE = 0.85; // the town is built life-size around its gate and then shrunk
const VILLAMAYOR_Z = 92; // Villamayor de Campos, at the other end of the road
// Where each town stands (world x, z of its centre, half width, depth), so no wheat grows there.
const TOWNS = [
  { name: 'Pueblo de Villalpando', x: ROAD_X, z: TOWN_Z, scale: TOWN_SCALE, seed: 0, turn: 0, villalpando: true, onRoad: true, haze: 0 },
  { name: 'Villamayor de Campos', x: ROAD_X, z: VILLAMAYOR_Z, scale: 0.9, seed: 57, turn: Math.PI, villalpando: false, onRoad: true, haze: 0.2 },
  { name: 'Pueblo lejano', x: ROAD_X + 30, z: -102, scale: 0.8, seed: 101, turn: 0, villalpando: false, haze: 0.3 },
];
const SKY_RADIUS = 110; // camera distance (<= 13) + 110 stays inside the host far plane (250)
const NEAR_FIELD = 15.5; // detailed wheat up to here; simpler wheat beyond, up to FAR_FIELD
const FAR_FIELD = 55;
const HORIZON_FIELD = 100; // the last, simplest wheat: it reaches the towns and the horizon
const ROAD_START = VILLAMAYOR_Z - 1; // the road runs all the way from Villamayor de Campos
const STALK_HEIGHT = 0.97;
// The field as an instrument: how many hand points and gusts the shader keeps.
export const HAND_POINTS = 8;
export const GUSTS = 6;
export const GUST_SPEED = 7.0; // m/s, a brisk gust over a cereal plain
export const GUST_WIDTH = 2.6; // m, the width of the front of a gust
const SIGN_POSITION = [ROAD_X + ROAD_EDGE + 1.25, GROUND, 0.6];
// Its twin on the other shoulder: the end-of-town sign (S-510, the name crossed out)
// for the drivers leaving Villalpando, turned to face them. From here only its back shows.
const EXIT_SIGN_POSITION = [ROAD_X - ROAD_EDGE - 1.25, GROUND, 0.6];
// Traffic signs on both sides, in the order the real road shows them (Google Street
// View, 2026): [z, kind, side]. side 1 = right shoulder, facing drivers going to
// Villalpando (towards -z); side -1 = left shoulder, turned round: the signs for the
// drivers coming out of Villalpando, whose right-hand side that is.
const SIGN_X = ROAD_X + ROAD_EDGE + 0.75;
const TRAFFIC_SIGNS = [
  [30, 'deer', 1], [-2, '50', 1], [-7, 'no-overtaking', 1], [-12, 'junction-right', 1],
  [6, '90', -1, 'out'], [16, 'deer', -1, 'out'], [-36, 'junction-left', -1, 'out'],
];
// The entrance of Villalpando on this road, as in the photo: a mushroom-shaped water
// tower, a ruined square brick tower, farm sheds, a row of solar panels and the
// cypresses of the cemetery. [x, z] of each, so no wheat grows under them.
const LANDMARKS = {
  waterTower: [ROAD_X + 42, -90],
  brickTower: [ROAD_X + 21, -71],
  sheds: [[ROAD_X - 16, -56], [ROAD_X - 16, -63]],
  solar: [ROAD_X + 26, -54],
  cypresses: [ROAD_X + 36, -62],
};

// Where no wheat grows: the road, the foot of the sign and the town.
// Tierra de Campos is not only wheat: the land is a patchwork of plots. Stubble
// after the harvest, ploughed fallow and green alfalfa, with dovecotes of adobe,
// hay bales, a dirt track crossing the road and a power line along it.
// [x, z, width, depth, turn, kind]: fixed, so the landscape is the same every time.
const PLOTS = [
  [-30, -22, 18, 12, 0.2, 'fallow'], [-24, 26, 14, 20, -0.15, 'stubble'], [30, 12, 16, 14, 0.1, 'alfalfa'],
  [26, -36, 20, 12, -0.1, 'stubble'], [-46, -52, 22, 16, 0.3, 'stubble'], [42, 46, 18, 18, 0.25, 'fallow'],
  [-52, 12, 16, 24, 0, 'alfalfa'], [22, 64, 22, 14, -0.2, 'stubble'], [-34, 62, 20, 14, 0.15, 'fallow'],
  [56, -14, 14, 22, -0.3, 'stubble'], [-18, -42, 16, 10, 0.08, 'fallow'], [-30, -60, 22, 12, -0.1, 'alfalfa'],
  [22, -56, 14, 10, 0.12, 'fallow'],
];
const TRACK_Z = -24; // a dirt track crossing the road
// Dovecotes: [x, z, round?]. The round adobe palomar is the emblem of Tierra de Campos.
// Many are abandoned and half fallen: the rammed earth melts with the rain once the roof goes.
const DOVECOTES = [[-15, -13, 'round'], [20, -24, 'ruin'], [-27, 6, 'square'], [-13, -52, 'ruin'], [-31, -40, 'round']];
// A poplar plantation (chopera) beside the track, where a stream crosses the plain.
const CHOPERA = { x: -46, z: -31, rows: 3, columns: 6, step: 3.4 };

function inPlot(x, z, [px, pz, w, d, turn]) {
  const dx = x - px;
  const dz = z - pz;
  const c = Math.cos(turn);
  const sn = Math.sin(turn);
  return Math.abs(dx * c - dz * sn) < w / 2 && Math.abs(dx * sn + dz * c) < d / 2;
}

function freeOfWheat(x, z) {
  if (PLOTS.some((plot) => inPlot(x, z, plot))) return true;
  if (Math.abs(z - TRACK_Z) < 1.6) return true;
  if (DOVECOTES.some(([dx, dz]) => Math.hypot(x - dx, z - dz) < 3)) return true;
  if (Math.hypot(x - LANDMARKS.waterTower[0], z - LANDMARKS.waterTower[1]) < 3.5) return true;
  if (Math.hypot(x - LANDMARKS.brickTower[0], z - LANDMARKS.brickTower[1]) < 3.5) return true;
  if (LANDMARKS.sheds.some(([sx, sz]) => Math.abs(x - sx) < 5 && Math.abs(z - sz) < 3)) return true;
  if (Math.abs(x - LANDMARKS.solar[0]) < 7 && Math.abs(z - LANDMARKS.solar[1]) < 3) return true;
  if (Math.abs(x - LANDMARKS.cypresses[0]) < 9 && Math.abs(z - LANDMARKS.cypresses[1]) < 2) return true;
  const half = (CHOPERA.columns * CHOPERA.step) / 2;
  if (Math.abs(x - CHOPERA.x) < half && Math.abs(z - CHOPERA.z) < (CHOPERA.rows * CHOPERA.step) / 2 + 0.6) return true;
  const onRoad = Math.abs(x - ROAD_X) < ROAD_EDGE + 0.1;
  const nearSign = Math.hypot(x - SIGN_POSITION[0], z - SIGN_POSITION[2]) < 0.8
    || Math.hypot(x - EXIT_SIGN_POSITION[0], z - EXIT_SIGN_POSITION[2]) < 0.8
    || TRAFFIC_SIGNS.some(([sz, , side]) => Math.hypot(x - (ROAD_X + side * (SIGN_X - ROAD_X)), z - sz) < 0.7);
  const inTown = TOWNS.some((town) => Math.abs(x - town.x) < (town.villalpando ? 22 : 12) * town.scale + 1 && Math.abs(z - town.z) < (town.villalpando ? 10 : 5) * town.scale + 1);
  return onRoad || nearSign || inTown;
}

// Deterministic pseudo-random numbers: the same seed builds the same field.
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Bend every stalk on the GPU: the higher a vertex, the more it leans (h * h).
// One uniform per frame moves thousands of stalks; each one has its own phase.
function bendWithTheWind(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uLean;
uniform float uRipple;
uniform float uIdle;
uniform float uTime;
uniform float uBreeze;
uniform vec2 uWindDir;
uniform vec4 uHand[HAND_POINTS];
uniform vec4 uGust[GUSTS];
uniform vec4 uGustDir[GUSTS];
uniform float uClock;
uniform float uRipe;
uniform float uCut;
attribute float aPhase;
varying float vHeight;
varying float vRipe;`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
float h = clamp(position.y / ${STALK_HEIGHT.toFixed(2)}, 0.0, 1.0);
vHeight = h;
vec2 base = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
// Ripeness: no two stalks ripen at once. Green wheat is shorter and stands straighter.
float ripe = clamp(uRipe * 1.35 - fract(aPhase * 1.7) * 0.35, 0.0, 1.0);
vRipe = ripe;
transformed.y *= mix(0.55, 1.0, ripe);
// After the harvest only the stubble is left: everything above the cut collapses.
if (uCut > 0.5 && position.y > 0.2) transformed = vec3(transformed.x * 0.15, 0.2, transformed.z * 0.15);
h *= mix(0.55, 1.0, ripe) * (1.0 - 0.8 * uCut);
// The hand: a short trail of points where the pointer brushed the field. Each pushes
// the stalks away from it, harder the closer they are and the fresher the touch.
vec2 push = vec2(0.0);
for (int i = 0; i < HAND_POINTS; i++) {
  vec4 hand = uHand[i];
  vec2 away = base - hand.xy;
  float d = length(away);
  push += (d > 0.0001 ? away / d : vec2(0.0)) * hand.z * (1.0 - smoothstep(0.0, hand.w, d));
}
// Gusts: a front that runs across the field from where it was born. Straight gusts
// come from a direction; round ones spread out from a point, like a stone in water.
for (int i = 0; i < GUSTS; i++) {
  vec4 g = uGust[i];
  vec4 gd = uGustDir[i];
  float age = uClock - g.z;
  if (g.w <= 0.0 || age < 0.0 || age > 9.0) continue;
  vec2 from = base - g.xy;
  float r = length(from);
  float along = gd.z > 0.5 ? r : dot(from, gd.xy);
  float x = (along - age * ${GUST_SPEED.toFixed(1)}) / ${GUST_WIDTH.toFixed(1)};
  vec2 way = gd.z > 0.5 ? (r > 0.0001 ? from / r : vec2(0.0)) : gd.xy;
  push += way * g.w * exp(-x * x) * exp(-age * 0.16);
}
float pushed = length(push);
if (pushed > 0.9) push *= 0.9 / pushed;
float wave = sin(base.x * 0.55 + base.y * 0.35 - uTime * 2.4 + aPhase * 0.6);
// Gusts of breeze run across the field on the animation clock, so it moves even in silence.
float gust = 0.5 + 0.5 * sin(base.x * 0.22 + base.y * 0.32 - uBreeze * 1.3);
float breeze = uIdle * (0.35 + gust * gust + 0.3 * sin(uBreeze * 3.1 + aPhase));
float bend = (uLean * (0.82 + 0.18 * sin(aPhase)) + uRipple * wave + breeze) * h * h;
vec2 lean = uWindDir * bend * 0.9 + push * h * h;
transformed.xz += lean;
transformed.y -= dot(lean, lean) * 0.4 * h;`);
    // Inside a field little light reaches the ground: the stalks darken towards their
    // feet and the ears catch the light at the top. Cheap ambient occlusion.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vHeight;
varying float vRipe;
uniform float uCut;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// Green wheat in May, golden in July, pale straw after the harvest.
diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.5, 0.95, 0.42), diffuseColor.rgb, smoothstep(0.15, 0.95, vRipe));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.76, 0.52), uCut * 0.6);
diffuseColor.rgb *= mix(0.42, 1.08, smoothstep(0.0, 0.85, vHeight));`);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#define HAND_POINTS ${HAND_POINTS}
#define GUSTS ${GUSTS}
#include <common>`);
  };
  material.customProgramCacheKey = () => 'campo-de-trigo-instrumento';
}

function stalkGeometry(THREE, detail) {
  // Far stalks are seen from far away: fewer sides, same silhouette.
  const stalk = new THREE.CylinderGeometry(0.008, 0.014, 0.8, detail ? 4 : 3, detail ? 4 : 2);
  stalk.translate(0, 0.4, 0);
  const ear = new THREE.SphereGeometry(1, detail ? 6 : 4, detail ? 5 : 3);
  ear.scale(0.034, 0.12, 0.03);
  ear.translate(0, 0.86, 0);
  if (!detail) return mergeGeometries([stalk, ear], true);
  // Close up, a stalk also has a dry leaf hanging from it and long awns on the ear.
  const leaf = new THREE.PlaneGeometry(0.028, 0.34, 1, 3);
  const bend = leaf.getAttribute('position');
  for (let i = 0; i < bend.count; i++) {
    const t = (bend.getY(i) + 0.17) / 0.34;
    bend.setZ(i, t * t * 0.12); // the blade curls away as it goes up
  }
  leaf.rotateZ(-0.45);
  leaf.translate(0.06, 0.36, 0);
  const awns = [];
  for (let i = 0; i < 6; i++) {
    const awn = new THREE.ConeGeometry(0.0035, 0.17, 3);
    awn.translate(0, 0.085, 0);
    awn.rotateZ((i % 2 ? 1 : -1) * (0.08 + i * 0.03));
    awn.rotateY((i / 6) * Math.PI * 2);
    awn.translate(0, 0.9 + i * 0.012, 0);
    awns.push(awn);
  }
  const body = mergeGeometries([stalk, leaf]);
  const head = mergeGeometries([ear, ...awns]);
  [stalk, leaf, ear, ...awns].forEach((geometry) => geometry.dispose());
  const stalkAndEar = mergeGeometries([body, head], true);
  body.dispose();
  head.dispose();
  return stalkAndEar;
}

// Plant `count` stalks between two radii. Both layers share the materials and the
// wind uniforms, so the whole field leans as one.
function plant(THREE, { name, count, inner, outer, detail, materials, seed, size }) {
  const next = random(seed);
  const spots = [];
  while (spots.length < count) {
    const radius = Math.sqrt(inner * inner + next() * (outer * outer - inner * inner));
    const angle = next() * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (!freeOfWheat(x, z)) spots.push([x, z, next(), next()]);
  }
  const geometry = stalkGeometry(THREE, detail);
  const phases = new Float32Array(spots.length);
  const field = new THREE.InstancedMesh(geometry, materials, spots.length);
  field.name = name;
  const matrix = new THREE.Matrix4();
  const tone = new THREE.Color();
  spots.forEach(([x, z, grow, phase], i) => {
    const scale = size[0] + grow * size[1];
    matrix.makeScale(scale, scale, scale).setPosition(x, GROUND, z);
    field.setMatrixAt(i, matrix);
    // No two stalks ripen alike: a little lighter, darker or greener each.
    tone.setRGB(0.9 + grow * 0.14, 0.9 + phase * 0.1, 0.86 + grow * 0.08);
    field.setColorAt(i, tone);
    phases[i] = phase * Math.PI * 2;
  });
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  field.frustumCulled = false; // the shader moves the stalks beyond their resting bounds
  return field;
}

function plantField(THREE, uniforms, seed) {
  const stalkMaterial = new THREE.MeshStandardMaterial({ color: '#cfa95a', roughness: 0.85, side: THREE.DoubleSide, fog: false });
  const earMaterial = new THREE.MeshStandardMaterial({ color: '#ecc66a', roughness: 0.6, emissive: '#f4c96a', emissiveIntensity: 0.1, fog: false });
  bendWithTheWind(stalkMaterial, uniforms);
  bendWithTheWind(earMaterial, uniforms);
  const materials = [stalkMaterial, earMaterial];
  const field = plant(THREE, { name: 'Campo de trigo', count: 8500, inner: 0, outer: NEAR_FIELD, detail: true, materials, seed, size: [0.65, 0.3] });
  const farField = plant(THREE, { name: 'Trigo lejano', count: 14000, inner: NEAR_FIELD, outer: FAR_FIELD, detail: false, materials, seed: seed + 1, size: [0.8, 0.45] });
  const horizonField = plant(THREE, { name: 'Trigo del horizonte', count: 22000, inner: FAR_FIELD, outer: HORIZON_FIELD, detail: false, materials, seed: seed + 2, size: [1.0, 0.6] });
  return { field, farField, horizonField, earMaterial };
}

const HORIZON = '#efd9a8'; // the sky and the far ground meet in this colour

function skyAndGround(THREE, root) {
  // The sky itself lives in cielo.js; here only the ground under the field.
  // A ring with many circles of vertices, so the colour can change with distance:
  // golden earth under the wheat, the colour of far wheat, then the horizon haze.
  const disc = new THREE.RingGeometry(0, SKY_RADIUS - 2, 96, 40);
  const stops = [[0, '#c49846'], [NEAR_FIELD, '#c9a050'], [FAR_FIELD, '#cfa85a'], [HORIZON_FIELD, '#d8b872'], [SKY_RADIUS - 2, HORIZON]];
  const tint = [];
  const points = disc.getAttribute('position');
  const color = new THREE.Color();
  for (let i = 0; i < points.count; i++) {
    const r = Math.hypot(points.getX(i), points.getY(i));
    const k = stops.findIndex(([edge]) => edge >= r);
    const [r0, c0] = stops[Math.max(0, k - 1)];
    const [r1, c1] = stops[Math.max(0, k)];
    color.set(c0).lerp(new THREE.Color(c1), r1 > r0 ? (r - r0) / (r1 - r0) : 0);
    tint.push(color.r, color.g, color.b);
  }
  disc.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  const ground = new THREE.Mesh(disc, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: false }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND;
  ground.receiveShadow = true;
  ground.name = 'Tierra';
  root.add(ground);
}

// A grainy surface drawn once in a canvas and repeated along the road: worn
// asphalt with darker tyre tracks and patches, or the gravel of the hard shoulder.
function surfaceTexture(THREE, kind, repeatAlong) {
  if (typeof document === 'undefined') return null; // unit tests run without a DOM
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const next = random(kind === 'asphalt' ? 41 : 43);
  const base = kind === 'asphalt' ? [66, 64, 61] : [186, 162, 120];
  ctx.fillStyle = `rgb(${base})`;
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1800; i++) {
    const shade = (next() - 0.5) * (kind === 'asphalt' ? 20 : 34); // fine grain, not speckles
    ctx.fillStyle = `rgb(${base.map((c) => Math.round(c + shade))})`;
    ctx.fillRect(next() * 128, next() * 256, 1 + next() * 2, 1 + next() * 2);
  }
  if (kind === 'asphalt') {
    // Where the tyres go, one lane each way: barely darker, with soft edges.
    for (const x of [22, 44, 84, 106]) {
      const track = ctx.createLinearGradient(x - 8, 0, x + 8, 0);
      track.addColorStop(0, 'rgba(20, 20, 20, 0)');
      track.addColorStop(0.5, 'rgba(20, 20, 20, 0.1)');
      track.addColorStop(1, 'rgba(20, 20, 20, 0)');
      ctx.fillStyle = track;
      ctx.fillRect(x - 8, 0, 16, 256);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, repeatAlong);
  texture.anisotropy = 8;
  return texture;
}

// A two-lane country road: worn asphalt, gravel hard shoulders, solid edge
// lines, a dashed centre line, and white roadside posts with orange reflectors.
function road(THREE, root) {
  const group = new THREE.Group();
  group.name = 'Carretera';
  const length = ROAD_START - TOWN_Z;
  const centerZ = (ROAD_START + TOWN_Z) / 2;
  const strip = (width, x, y, material) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(ROAD_X + x, GROUND + y, centerZ);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const gravelMap = surfaceTexture(THREE, 'gravel', length / 4);
  const gravel = new THREE.MeshStandardMaterial({ color: gravelMap ? '#ffffff' : '#b09870', map: gravelMap, roughness: 1, fog: false });
  strip(ROAD_EDGE * 2, 0, 0.003, gravel);
  const asphaltMap = surfaceTexture(THREE, 'asphalt', length / 3);
  strip(ROAD_HALF * 2, 0, 0.006, new THREE.MeshStandardMaterial({ color: asphaltMap ? '#ffffff' : '#3c3b39', map: asphaltMap, roughness: 0.92, fog: false }));
  // Road paint carries glass beads that send light back: at night it still reads in the
  // moonlight, so it is tinted by hand and never goes darker than a soft grey.
  const paint = new THREE.MeshBasicMaterial({ color: '#e6e2d6', fog: false });
  paint.userData.noTint = true;
  paint.userData.base = paint.color.clone();
  for (const side of [-(ROAD_HALF - 0.15), ROAD_HALF - 0.15]) strip(0.12, side, 0.011, paint);
  const dashes = Math.floor(length / 7); // 2.5 m of paint, 4.5 m of gap
  const dash = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 2.5), paint, dashes);
  const matrix = new THREE.Matrix4();
  const flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  for (let i = 0; i < dashes; i++) {
    matrix.copy(flat).setPosition(ROAD_X, GROUND + 0.011, ROAD_START - 1.25 - i * 7);
    dash.setMatrixAt(i, matrix);
  }
  group.add(dash);
  // Roadside posts (hitos de arista): slim triangular white posts with a black band
  // and a small reflector facing the traffic. One every 18 m on each side, staggered.
  const spots = [];
  for (let z = ROAD_START - 2; z > TOWN_Z + 9 * TOWN_SCALE; z -= 18) {
    spots.push([ROAD_X - ROAD_EDGE - 0.15, z, 0], [ROAD_X + ROAD_EDGE + 0.15, z - 9, Math.PI]);
  }
  const body = new THREE.CylinderGeometry(0.06, 0.08, 0.9, 3);
  body.translate(0, 0.45, 0);
  const band = new THREE.CylinderGeometry(0.066, 0.07, 0.14, 3);
  band.translate(0, 0.72, 0);
  const reflector = new THREE.PlaneGeometry(0.05, 0.08);
  reflector.translate(0, 0.72, 0.042);
  const post = mergeGeometries([body, band, reflector], true);
  [body, band, reflector].forEach((geometry) => geometry.dispose());
  const posts = new THREE.InstancedMesh(post, [
    new THREE.MeshStandardMaterial({ color: '#f1efe7', roughness: 0.55, fog: false }),
    new THREE.MeshBasicMaterial({ color: '#202020', fog: false }),
    new THREE.MeshBasicMaterial({ color: '#f0a040', fog: false }),
  ], spots.length);
  spots.forEach(([x, z, turn], i) => {
    matrix.makeRotationY(turn).setPosition(x, GROUND, z);
    posts.setMatrixAt(i, matrix);
  });
  posts.castShadow = true;
  posts.name = 'Hitos de la carretera';
  group.add(posts);
  root.add(group);
  return paint;
}

// The face of a Spanish town sign: white, black border and black capitals.
// The back is the "end of town" sign: the same name crossed out by a red band.
function signTexture(THREE, crossedOut) {
  if (typeof document === 'undefined') return null; // unit tests run without a DOM
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f7f7f2';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 16;
  ctx.strokeRect(22, 22, canvas.width - 44, canvas.height - 44);
  ctx.fillStyle = '#111';
  ctx.font = 'bold 150px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VILLALPANDO', canvas.width / 2, canvas.height / 2 + 6, canvas.width - 110);
  if (crossedOut) {
    ctx.strokeStyle = '#c8102e';
    ctx.lineWidth = 46;
    ctx.beginPath();
    ctx.moveTo(60, canvas.height - 50);
    ctx.lineTo(canvas.width - 60, 50);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Spanish traffic signs drawn on a canvas: a red-ringed circle with the limit
// (R-301) or a red-bordered warning triangle with a black deer (P-24).
function trafficTexture(THREE, kind) {
  if (typeof document === 'undefined') return null; // unit tests run without a DOM
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#111';
  if (kind === 'no-overtaking') {
    // R-305: a red ring with two cars seen from behind, the overtaking one in red.
    ctx.fillStyle = '#c8102e';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7f7f2';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.37, 0, Math.PI * 2);
    ctx.fill();
    const car = (x, colour) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.roundRect(x - 52, size / 2 - 10, 104, 50, 12); // body
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(x - 36, size / 2 - 46, 72, 44, 14); // cabin
      ctx.fill();
      ctx.fillStyle = '#f7f7f2';
      ctx.beginPath();
      ctx.roundRect(x - 26, size / 2 - 38, 52, 24, 6); // rear window
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.fillRect(x - 48, size / 2 + 36, 22, 22); // wheels
      ctx.fillRect(x + 26, size / 2 + 36, 22, 22);
    };
    car(size / 2 - 64, '#c8102e');
    car(size / 2 + 64, '#111');
  } else if (kind === '90' || kind === '50') {
    ctx.fillStyle = '#c8102e';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7f7f2';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.37, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 230px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kind, size / 2, size / 2 + 12, size * 0.6);
  } else {
    const tri = (inset) => {
      ctx.beginPath();
      ctx.moveTo(size / 2, 18 + inset * 1.9);
      ctx.lineTo(size - 12 - inset * 1.6, size - 40 - inset);
      ctx.lineTo(12 + inset * 1.6, size - 40 - inset);
      ctx.closePath();
    };
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#c8102e';
    tri(0);
    ctx.fill();
    ctx.fillStyle = '#f7f7f2';
    tri(48);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.save();
    ctx.translate(size / 2, size * 0.64);
    if (kind === 'deer') drawDeer(ctx);
    else drawJunction(ctx, kind === 'junction-left' ? -1 : 1);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// A leaping deer, the P-24 pictogram drawn freely (not traced): a solid body
// stretched in the jump, neck up, branching antlers and legs reaching out.
function drawDeer(ctx) {
  ctx.save();
  ctx.translate(-4, 26);
  ctx.scale(1.08, 1.08);
  ctx.rotate(-0.22);
  ctx.fillStyle = '#111';
  ctx.strokeStyle = '#111';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath(); // body, chest and haunch in one shape
  ctx.moveTo(-86, -8);
  ctx.quadraticCurveTo(-80, -36, -40, -34);
  ctx.lineTo(42, -36);
  ctx.quadraticCurveTo(70, -36, 78, -16);
  ctx.quadraticCurveTo(80, 18, 48, 22);
  ctx.lineTo(-44, 24);
  ctx.quadraticCurveTo(-84, 24, -86, -8);
  ctx.fill();
  ctx.beginPath(); // neck and head
  ctx.moveTo(46, -30);
  ctx.lineTo(70, -84);
  ctx.quadraticCurveTo(80, -98, 96, -92);
  ctx.lineTo(122, -80);
  ctx.quadraticCurveTo(128, -72, 118, -68);
  ctx.lineTo(96, -66);
  ctx.lineTo(80, -12);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 9; // antlers
  ctx.beginPath();
  ctx.moveTo(84, -94); ctx.lineTo(70, -128); ctx.lineTo(50, -146);
  ctx.moveTo(74, -118); ctx.lineTo(92, -140);
  ctx.moveTo(66, -136); ctx.lineTo(70, -156);
  ctx.stroke();
  ctx.lineWidth = 16; // legs: front pair folded forward, hind pair pushing back
  ctx.beginPath();
  ctx.moveTo(56, 10); ctx.lineTo(92, 34); ctx.lineTo(120, 26);
  ctx.moveTo(40, 14); ctx.lineTo(66, 52); ctx.lineTo(92, 56);
  ctx.moveTo(-58, 12); ctx.lineTo(-98, 40); ctx.lineTo(-132, 40);
  ctx.moveTo(-46, 18); ctx.lineTo(-80, 60); ctx.lineTo(-108, 68);
  ctx.stroke();
  ctx.lineWidth = 12; // tail
  ctx.beginPath();
  ctx.moveTo(-84, -16); ctx.lineTo(-100, -30);
  ctx.stroke();
  ctx.restore();
}

// P-1b / P-1c: the main road as a thick vertical bar with a thinner road joining
// from the right (side 1) or from the left (side -1).
function drawJunction(ctx, side) {
  ctx.fillStyle = '#111';
  ctx.fillRect(-22, -150, 44, 220);
  ctx.fillRect(side > 0 ? 0 : -82, -50, 82, 30);
}

// The verge, as in the photo: tall green grass on both sides between the dirt
// shoulder and the field, dotted with red poppies. Two instanced meshes.
function verge(THREE, root, seed) {
  const next = random(seed);
  const tufts = [];
  for (let z = ROAD_START - 1; z > TOWN_Z + 10; z -= 0.14) {
    for (const side of [-1, 1]) {
      if (next() < 0.1) continue;
      const x = ROAD_X + side * (ROAD_EDGE + 0.05 + next() * 1.1);
      if (Math.abs(z - TRACK_Z) < 1.6) continue;
      tufts.push([x, z + (next() - 0.5) * 0.2, 0.35 + next() * 0.45, next()]);
    }
  }
  // One tuft: seven thin blades fanning out from the ground and bending outwards.
  const vertices = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + k * 0.7;
    const lean = 0.12 + (k % 3) * 0.08;
    const h = 0.7 + (k % 4) * 0.1;
    const bx = Math.cos(a) * 0.03;
    const bz = Math.sin(a) * 0.03;
    const wx = -Math.sin(a) * 0.022;
    const wz = Math.cos(a) * 0.022;
    const tx = Math.cos(a) * (0.03 + lean);
    const tz = Math.sin(a) * (0.03 + lean);
    vertices.push(bx - wx, 0, bz - wz, bx + wx, 0, bz + wz, tx, h, tz);
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  blade.computeVertexNormals();
  const grass = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, side: THREE.DoubleSide, fog: false }), tufts.length);
  grass.name = 'Hierba del arcén';
  const matrix = new THREE.Matrix4();
  const tilt = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const colour = new THREE.Color();
  const poppies = [];
  tufts.forEach(([x, z, h, t], i) => {
    tilt.setFromEuler(new THREE.Euler((next() - 0.5) * 0.3, next() * Math.PI, (next() - 0.5) * 0.3));
    matrix.compose(position.set(x, GROUND, z), tilt, scale.set(1 + t * 0.8, h, 1 + t * 0.8));
    grass.setMatrixAt(i, matrix);
    // Greens of spring grass with a few dry straw-coloured tufts.
    colour.set(t < 0.15 ? '#b9a25e' : t < 0.6 ? '#6f8a3c' : '#86a04a');
    grass.setColorAt(i, colour);
    if (next() < 0.16) poppies.push([x + (next() - 0.5) * 0.2, z, h * 0.9 + 0.05]);
  });
  grass.instanceMatrix.needsUpdate = true;
  grass.receiveShadow = true;
  root.add(grass);
  const flower = new THREE.SphereGeometry(0.05, 6, 4);
  const red = new THREE.InstancedMesh(flower, new THREE.MeshStandardMaterial({ color: '#d42a1c', roughness: 0.7, fog: false }), poppies.length);
  red.name = 'Amapolas';
  poppies.forEach(([x, z, y], i) => {
    matrix.makeTranslation(x, GROUND + y, z);
    red.setMatrixAt(i, matrix);
  });
  red.instanceMatrix.needsUpdate = true;
  root.add(red);
}

function trafficSigns(THREE, root) {
  const group = new THREE.Group();
  group.name = 'Señales de tráfico';
  const metal = new THREE.MeshStandardMaterial({ color: '#9ea4a8', metalness: 0.6, roughness: 0.45, fog: false });
  const postGeometry = new THREE.CylinderGeometry(0.035, 0.035, 2.3, 10);
  const circleBack = new THREE.CylinderGeometry(0.45, 0.45, 0.02, 32);
  circleBack.rotateX(Math.PI / 2);
  // A 3-sided cylinder lying flat is a triangular plate; rotated so its apex points up.
  const triangleBack = new THREE.CylinderGeometry(0.7, 0.7, 0.02, 3);
  triangleBack.rotateX(-Math.PI / 2);
  const face = new THREE.PlaneGeometry(1.24, 1.24);
  for (const [z, kind, side, facing] of TRAFFIC_SIGNS) {
    const sign = new THREE.Group();
    const label = { deer: 'P-24 ciervos', '50': 'R-301 50', '90': 'R-301 90', 'no-overtaking': 'R-305 prohibido adelantar', 'junction-right': 'P-1b intersección', 'junction-left': 'P-1c intersección' }[kind];
    sign.name = `Señal ${label}${side < 0 ? ' (izquierda)' : ''}`;
    sign.position.set(ROAD_X + side * (SIGN_X - ROAD_X), GROUND, z);
    const post = new THREE.Mesh(postGeometry, metal);
    post.position.set(0, 1.15, -0.06); // behind the plate: a thinner gap let the post show through the face
    post.castShadow = true;
    sign.add(post);
    const round = kind === '90' || kind === '50' || kind === 'no-overtaking';
    const back = new THREE.Mesh(round ? circleBack : triangleBack, metal);
    back.position.set(0, round ? 1.9 : 1.84 - 0.15, -0.012);
    back.castShadow = true;
    sign.add(back);
    const map = trafficTexture(THREE, kind);
    const front = new THREE.Mesh(round ? new THREE.CircleGeometry(0.45, 40) : face, new THREE.MeshStandardMaterial({ color: '#ffffff', map, transparent: !round && Boolean(map), alphaTest: 0.5, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.4, roughness: 0.4, fog: false }));
    front.position.set(0, round ? 1.9 : 1.84, 0.001);
    if (!round) front.scale.set(0.95, 0.95, 1);
    sign.add(front);
    // Lean the face a little towards the road, as real signs are set.
    sign.rotation.y = facing === 'out' ? Math.PI - 0.12 : -0.12 * side;
    group.add(sign);
  }
  root.add(group);
  return group;
}

function exitSign(THREE, root) {
  const sign = new THREE.Group();
  sign.name = 'Cartel de salida de Villalpando';
  sign.position.set(...EXIT_SIGN_POSITION);
  sign.rotation.y = Math.PI; // faces the drivers coming out of the town, towards +z
  const metal = new THREE.MeshStandardMaterial({ color: '#9ea4a8', metalness: 0.6, roughness: 0.45, fog: false });
  const postGeometry = new THREE.CylinderGeometry(0.035, 0.035, 1.72, 10);
  for (const x of [-0.62, 0.62]) {
    const post = new THREE.Mesh(postGeometry, metal);
    post.position.set(x, 0.86, -0.04);
    sign.add(post);
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.53, 0.03), metal);
  board.position.y = 1.42;
  board.castShadow = true;
  sign.add(board);
  const map = signTexture(THREE, true);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 0.5), new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : '#f7f7f2', map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.55, roughness: 0.4, fog: false }));
  face.name = 'Villalpando tachado';
  face.position.set(0, 1.42, 0.017);
  sign.add(face);
  root.add(sign);
  return { sign, pickables: [board, face] };
}

function townSign(THREE, root) {
  const sign = new THREE.Group();
  sign.name = 'Cartel de Villalpando';
  sign.position.set(...SIGN_POSITION);
  const metal = new THREE.MeshStandardMaterial({ color: '#9ea4a8', metalness: 0.6, roughness: 0.45, fog: false });
  const postGeometry = new THREE.CylinderGeometry(0.035, 0.035, 1.72, 10);
  for (const x of [-0.62, 0.62]) {
    const post = new THREE.Mesh(postGeometry, metal);
    post.position.set(x, 0.86, -0.04);
    post.castShadow = true;
    sign.add(post);
  }
  // The plate hangs from two clamps at its top edge, between the posts: the mids
  // rattle it there (see update). The posts stay still.
  const plate = new THREE.Group();
  plate.name = 'Placa del cartel';
  plate.position.y = 1.42 + 0.265;
  sign.add(plate);
  for (const x of [-0.62, 0.62]) {
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.1), metal);
    clamp.position.set(x, 0, -0.03);
    plate.add(clamp);
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.53, 0.03), metal);
  board.position.y = -0.265;
  board.castShadow = true;
  plate.add(board);
  // Only the front is painted: the back is the bare metal plate, as on the real
  // road. The crossed-out name is on its own sign across the road (exitSign).
  const map = signTexture(THREE, false);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.66, 0.5), new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : '#f7f7f2', map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.55, roughness: 0.4, fog: false }));
  face.name = 'Villalpando';
  face.position.set(0, -0.265, 0.017);
  plate.add(face);
  root.add(sign);
  return { sign, plate, pickables: [board, face] };
}

// A flat texture with furrows for one kind of plot, drawn once in a canvas.
function plotTexture(THREE, kind) {
  if (typeof document === 'undefined') return null; // unit tests run without a DOM
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const colours = { stubble: ['#d8c084', '#c9ad6c'], fallow: ['#8f6a45', '#7a5636'], alfalfa: ['#7f9349', '#6c7f3b'] }[kind];
  ctx.fillStyle = colours[0];
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = colours[1];
  for (let y = 0; y < 128; y += 8) ctx.fillRect(0, y, 128, 3); // the furrows or rows of the machine
  const next = random(kind.length * 13);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(0, 0, 0, ${next() * 0.12})`;
    ctx.fillRect(next() * 128, next() * 128, 1 + next() * 2, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

// The crowns of the trees sway a little with the same breeze and wind as the wheat:
// the higher the leaves, the more they move.
function swayInTheBreeze(material, uniforms) {
  if (!uniforms) return;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uLean;
uniform float uIdle;
uniform float uBreeze;`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
float lift = max(0.0, position.y - (${GROUND.toFixed(2)} + 1.5));
float sway = (uIdle * 0.5 * sin(uBreeze * 1.6 + position.x * 0.4 + position.z * 0.3) + uLean * 0.12) * lift * 0.12;
transformed.x += sway;
transformed.z += sway * 0.3;`);
  };
  material.customProgramCacheKey = () => 'campo-de-trigo-sway';
}

// A small texture painted in a canvas and repeated. Null without a DOM (tests).
function paintTexture(THREE, width, height, paint, repeat) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), random(width * 7 + height));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.anisotropy = 4;
  return texture;
}

// Faint specks of dirt so a painted surface does not look flat.
function sprinkle(ctx, next, width, height, count, alpha) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = `rgba(0, 0, 0, ${next() * alpha})`;
    ctx.fillRect(next() * width, next() * height, 1 + next() * 2, 1);
  }
}

// A few long, thin clouds low over the plain, the way the sky looks over Tierra de
// Campos on a summer evening: soft streaks, never a full cover.
function clouds(THREE, root, seed) {
  if (typeof document === 'undefined') return; // unit tests run without a DOM
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const next = random(seed + 900);
  for (let i = 0; i < 14; i++) {
    const x = 30 + next() * 196;
    const y = 26 + next() * 14;
    const r = 14 + next() * 22;
    const puff = ctx.createRadialGradient(x, y, 0, x, y, r);
    puff.addColorStop(0, 'rgba(255, 250, 240, 0.55)');
    puff.addColorStop(1, 'rgba(255, 250, 240, 0)');
    ctx.fillStyle = puff;
    ctx.fillRect(0, 0, 256, 64);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Group();
  sky.name = 'Nubes';
  for (const [angle, height, width] of [[-2.2, 26, 70], [-1.55, 34, 55], [-0.6, 22, 80], [0.5, 30, 60], [2.6, 28, 75]]) {
    const cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: '#fff6e6', transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
    cloud.position.set(Math.sin(angle) * 95, height, -Math.cos(angle) * 95);
    cloud.scale.set(width, width / 4, 1);
    sky.add(cloud);
  }
  root.add(sky);
  return sky;
}

function tierraDeCampos(THREE, root, seed, uniforms) {
  const land = new THREE.Group();
  land.name = 'Tierra de Campos';
  const next = random(seed + 300);
  const flat = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  // The plots, one mesh per kind with its own texture.
  for (const kind of ['stubble', 'fallow', 'alfalfa']) {
    const map = plotTexture(THREE, kind);
    const pieces = PLOTS.filter((plot) => plot[5] === kind).map(([x, z, w, d, turn]) => {
      const plane = new THREE.PlaneGeometry(w, d);
      const uv = plane.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 6, uv.getY(i) * d / 6);
      plane.applyMatrix4(flat);
      plane.rotateY(turn);
      plane.translate(x, GROUND + 0.004, z);
      return plane;
    });
    const fallback = { stubble: '#d8c084', fallow: '#8f6a45', alfalfa: '#7f9349' }[kind];
    const mesh = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshStandardMaterial({ color: map ? '#ffffff' : fallback, map, roughness: 1, fog: false }));
    pieces.forEach((piece) => piece.dispose());
    mesh.receiveShadow = true;
    mesh.name = `Parcelas · ${kind}`;
    land.add(mesh);
  }
  // The dirt track crossing the road: two wheel ruts and a strip of dry grass between them.
  const trackLength = 2 * SKY_RADIUS * 0.9;
  const trackMap = paintTexture(THREE, 64, 64, (ctx, next) => {
    ctx.fillStyle = '#c6a979';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(120, 90, 55, 0.22)';
    for (const y of [14, 50]) ctx.fillRect(0, y - 5, 64, 10); // the ruts
    ctx.fillStyle = 'rgba(150, 150, 90, 0.35)';
    ctx.fillRect(0, 26, 64, 12); // grass down the middle
    sprinkle(ctx, next, 64, 64, 260, 0.1);
  }, [trackLength / 4, 1]);
  const track = new THREE.Mesh(new THREE.PlaneGeometry(trackLength, 2.6), new THREE.MeshStandardMaterial({ color: trackMap ? '#ffffff' : '#c2a473', map: trackMap, roughness: 1, fog: false }));
  track.rotation.x = -Math.PI / 2;
  track.position.set(0, GROUND + 0.002, TRACK_Z);
  track.name = 'Camino de tierra';
  land.add(track);

  // Surfaces drawn once: courses of rammed earth for the walls, rows of curved tiles,
  // rolled straw on the bales. Without a DOM (tests) they fall back to plain colours.
  const adobeMap = paintTexture(THREE, 128, 128, (ctx, next) => {
    ctx.fillStyle = '#cba679';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = `rgba(110, 80, 50, ${0.12 + next() * 0.08})`;
      ctx.fillRect(0, y, 128, 2); // the joints between courses of tapial
      ctx.fillStyle = `rgba(255, 240, 210, ${next() * 0.08})`;
      ctx.fillRect(0, y + 2, 128, 14);
    }
    // Rain runs down from the eaves and leaves darker streaks; the foot is darker
    // where the rain splashes back and the damp rises.
    for (let i = 0; i < 18; i++) {
      const x = next() * 128;
      const streak = ctx.createLinearGradient(0, 0, 0, 40 + next() * 60);
      streak.addColorStop(0, 'rgba(90, 65, 40, 0.22)');
      streak.addColorStop(1, 'rgba(90, 65, 40, 0)');
      ctx.fillStyle = streak;
      ctx.fillRect(x, 0, 2 + next() * 5, 100);
    }
    const foot = ctx.createLinearGradient(0, 96, 0, 128);
    foot.addColorStop(0, 'rgba(80, 58, 36, 0)');
    foot.addColorStop(1, 'rgba(80, 58, 36, 0.35)');
    ctx.fillStyle = foot;
    ctx.fillRect(0, 96, 128, 32);
    sprinkle(ctx, next, 128, 128, 500, 0.08);
  }, [4, 1]);
  const tileMap = paintTexture(THREE, 64, 32, (ctx, next) => {
    ctx.fillStyle = '#ad6a4e';
    ctx.fillRect(0, 0, 64, 32);
    for (let x = 0; x < 64; x += 8) {
      ctx.fillStyle = 'rgba(70, 35, 25, 0.35)';
      ctx.fillRect(x, 0, 2, 32); // the channels between rows of tiles
      ctx.fillStyle = `rgba(255, 220, 180, ${next() * 0.12})`;
      ctx.fillRect(x + 3, 0, 3, 32);
    }
  }, [10, 1]);
  const strawSide = paintTexture(THREE, 64, 64, (ctx, next) => {
    ctx.fillStyle = '#d6bb72';
    ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = `rgba(${next() < 0.5 ? '120, 95, 40' : '250, 230, 170'}, 0.3)`;
      ctx.fillRect(next() * 64, next() * 64, 6 + next() * 10, 1); // loose straws
    }
  }, [3, 1]);
  const strawEnd = paintTexture(THREE, 64, 64, (ctx) => {
    ctx.fillStyle = '#d9c07a';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = 'rgba(130, 100, 45, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let a = 0; a < Math.PI * 14; a += 0.15) ctx.lineTo(32 + Math.cos(a) * a * 0.7, 32 + Math.sin(a) * a * 0.7); // the roll
    ctx.stroke();
  }, [1, 1]);

  const lists = { adobe: [], lime: [], stone: [], brick: [], rubble: [], tiles: [], eaves: [], dark: [], wood: [], bark: [], straw: [], strawEnds: [], leaves: [], concrete: [], metal: [], panels: [], cypress: [], shedWalls: [], shedRoofs: [] };
  const shades = []; // soft dark patches on the ground where things stand
  const put = (list, geometry, x, y, z, turn = 0) => { geometry.rotateY(turn); geometry.translate(x, y, z); lists[list].push(geometry); };
  const shadeAt = (x, z, radius) => {
    const disc = new THREE.CircleGeometry(radius, 24);
    disc.rotateX(-Math.PI / 2);
    disc.translate(x, GROUND + 0.012, z);
    shades.push(disc);
  };
  // A leafy clump: a round blob with a bumpy surface, darker underneath and inside,
  // lighter where the sun hits the top. Coloured per vertex, so one material serves all.
  const dark = new THREE.Color('#4a6033');
  const mid = new THREE.Color('#728c4c');
  const light = new THREE.Color('#a6b56c');
  // Cypress greens: darker and bluer than the deciduous trees.
  const cypressDark = new THREE.Color('#1f3320');
  const cypressMid = new THREE.Color('#33512f');
  const cypressLight = new THREE.Color('#58764a');
  // sun: 0 inside / below the crown (shaded), 1 at the top (lit).
  const clump = (x, y, z, rx, ry, rz, { detail = 2, cypress = false, sun = 0.5 } = {}) => {
    const [cDark, cMid, cLight] = cypress ? [cypressDark, cypressMid, cypressLight] : [dark, mid, light];
    const blob = new THREE.IcosahedronGeometry(1, detail);
    blob.deleteAttribute('normal');
    blob.deleteAttribute('uv');
    const geometry = mergeVertices(blob);
    blob.dispose();
    const position = geometry.getAttribute('position');
    const colours = [];
    const k = next() * 10;
    const tint = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const px = position.getX(i);
      const py = position.getY(i);
      const pz = position.getZ(i);
      const bump = 1 + 0.2 * Math.sin(px * 5 + k) * Math.sin(py * 4 + k) * Math.sin(pz * 6 - k) + (next() - 0.5) * 0.22;
      position.setXYZ(i, px * bump * rx, py * bump * ry, pz * bump * rz);
      tint.copy(cDark).lerp(cMid, Math.min(1, (py + 1) / 1.4) * (0.55 + sun * 0.45));
      if (py > 0.1) tint.lerp(cLight, (py - 0.1) * (0.25 + sun * 0.6));
      tint.multiplyScalar(0.88 + next() * 0.24);
      colours.push(tint.r, tint.g, tint.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    geometry.computeVertexNormals();
    put('leaves', geometry, x, y, z);
  };
  // Dovecotes, as they stand in Tierra de Campos. The round one: a stone footing, a
  // drum of rammed earth, a whitewashed band with the pigeon holes over a ledge, a
  // brick dentil cornice, a tiled roof sloping in towards a second, smaller ring, and
  // a low door. The square one: a single slope of tiles facing south and, on the
  // tall back wall, the stepped crest with holes where the pigeons go in.
  for (const [x, z, kind] of DOVECOTES) {
    if (kind === 'round') {
      put('stone', new THREE.CylinderGeometry(2.3, 2.34, 0.4, 28), x, GROUND + 0.2, z);
      put('adobe', new THREE.CylinderGeometry(2.1, 2.25, 2.6, 28, 1, true), x, GROUND + 1.3, z);
      put('lime', new THREE.CylinderGeometry(2.12, 2.12, 0.35, 28, 1, true), x, GROUND + 2.35, z);
      put('lime', new THREE.CylinderGeometry(2.2, 2.2, 0.07, 28), x, GROUND + 2.15, z);
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        put('brick', new THREE.BoxGeometry(0.16, 0.1, 0.14), x + Math.cos(a) * 2.2, GROUND + 2.6, z + Math.sin(a) * 2.2, -a + Math.PI / 2);
      }
      put('tiles', new THREE.CylinderGeometry(1.25, 2.4, 0.6, 28, 1, true), x, GROUND + 2.95, z);
      put('eaves', new THREE.CylinderGeometry(2.42, 2.42, 0.09, 28, 1, true), x, GROUND + 2.66, z);
      put('adobe', new THREE.CylinderGeometry(1.25, 1.25, 0.7, 20, 1, true), x, GROUND + 3.4, z);
      put('tiles', new THREE.CylinderGeometry(0.5, 1.4, 0.35, 20), x, GROUND + 3.9, z);
      put('eaves', new THREE.CylinderGeometry(1.42, 1.42, 0.06, 20, 1, true), x, GROUND + 3.73, z);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        put('dark', new THREE.BoxGeometry(0.16, 0.12, 0.05), x + Math.cos(a) * 2.13, GROUND + 2.35, z + Math.sin(a) * 2.13, -a + Math.PI / 2);
      }
      put('dark', new THREE.BoxGeometry(0.7, 1.15, 0.05), x, GROUND + 0.58, z + 2.24);
      shadeAt(x, z, 3.4);
    } else if (kind === 'square') {
      const turn = 0.3;
      const along = (u, v) => [x + u * Math.cos(turn) + v * Math.sin(turn), z - u * Math.sin(turn) + v * Math.cos(turn)];
      put('stone', new THREE.BoxGeometry(3.3, 0.35, 3.3), x, GROUND + 0.17, z, turn);
      put('adobe', new THREE.BoxGeometry(3.2, 2.3, 3.2), x, GROUND + 1.15, z, turn);
      const [bx, bz] = along(0, -1.45);
      put('adobe', new THREE.BoxGeometry(3.2, 1.0, 0.3), bx, GROUND + 2.8, bz, turn); // the tall back wall
      for (let i = 0; i < 5; i++) {
        const [cx, cz] = along(-1.28 + i * 0.64, -1.45);
        put('adobe', new THREE.BoxGeometry(0.34, 0.35 + (i % 2) * 0.25, 0.3), cx, GROUND + 3.45, cz, turn); // the stepped crest
        put('dark', new THREE.BoxGeometry(0.12, 0.14, 0.32), cx, GROUND + 3.05, cz, turn);
      }
      const roof = new THREE.BoxGeometry(3.5, 0.14, 3.3);
      roof.rotateX(0.32); // one slope, falling to the south
      const [rx, rz] = along(0, 0.1);
      put('tiles', roof, rx, GROUND + 2.75, rz, turn);
      for (const u of [-1.6, 1.6]) {
        const [qx, qz] = along(u, 1.6);
        put('brick', new THREE.BoxGeometry(0.16, 2.3, 0.16), qx, GROUND + 1.15, qz, turn); // brick quoins at the corners
      }
      const [dx, dz] = along(0.6, 1.62);
      put('dark', new THREE.BoxGeometry(0.7, 1.1, 0.05), dx, GROUND + 0.55, dz, turn);
      shadeAt(x, z, 3.2);
    } else {
      // A ruin: the roof fell in long ago and the rain has eaten the walls. What is
      // left is an uneven ring, thick enough to show its section, open where it
      // collapsed, with mounds of earth, broken tiles and a beam among the wheat.
      const start = next() * Math.PI * 2;
      const arc = Math.PI * 1.45;
      const k = next() * 10;
      // The height of what is left along the ring: highest opposite the breach, with
      // a worn, uneven top, never a straight cut.
      const left = (theta) => {
        const t = Math.min(1, Math.max(0, (theta - start) / arc));
        return 0.35 + Math.pow(Math.sin(t * Math.PI), 0.7) * (2.1 + 0.3 * Math.sin(k)) + 0.22 * Math.sin(t * 17 + k) + 0.12 * Math.sin(t * 37 - k);
      };
      const angleOf = (px, pz) => {
        let theta = Math.atan2(px, pz); // the same angle convention as CylinderGeometry
        while (theta < start - 1e-4) theta += Math.PI * 2;
        return theta;
      };
      for (const radius of [2.2, 1.86]) {
        const wall = new THREE.CylinderGeometry(radius, radius + 0.05, 1, 40, 1, true, start, arc);
        wall.translate(0, 0.5, 0);
        const position = wall.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
          if (position.getY(i) > 0.5) position.setY(i, left(angleOf(position.getX(i), position.getZ(i))));
        }
        wall.computeVertexNormals();
        put('adobe', wall, x, GROUND, z);
      }
      // The top of the wall, between its two faces.
      const crest = new THREE.RingGeometry(1.86, 2.2, 40, 1, 0, arc);
      crest.rotateX(-Math.PI / 2);
      crest.rotateY(start - Math.PI / 2);
      const top = crest.getAttribute('position');
      for (let i = 0; i < top.count; i++) top.setY(i, left(angleOf(top.getX(i), top.getZ(i))) - 0.02);
      crest.computeVertexNormals();
      put('adobe', crest, x, GROUND, z);
      for (let i = 0; i < 6; i++) {
        const a = start + Math.PI * (1.5 + next() * 0.45);
        const r = 1 + next() * 1.8;
        const mound = new THREE.IcosahedronGeometry(0.6 + next() * 0.5, 1);
        mound.scale(1.4, 0.45, 1.1);
        put('rubble', mound, x + Math.cos(a) * r, GROUND + 0.1, z - Math.sin(a) * r, next() * 3);
      }
      for (let i = 0; i < 14; i++) {
        const a = next() * Math.PI * 2;
        const r = next() * 2.6;
        const tile = new THREE.BoxGeometry(0.26, 0.04, 0.14);
        tile.rotateZ((next() - 0.5) * 0.6);
        put('eaves', tile, x + Math.cos(a) * r, GROUND + 0.05, z + Math.sin(a) * r, next() * 3);
      }
      const beam = new THREE.BoxGeometry(2.6, 0.14, 0.14);
      beam.rotateZ(0.35);
      put('wood', beam, x + 0.4, GROUND + 0.5, z - 0.2, next() * 3);
      shadeAt(x, z, 3);
    }
  }
  // Round hay bales on the stubble: a straw side and two spiral ends each.
  for (const [px, pz, w, d, turn, kind] of PLOTS) {
    if (kind !== 'stubble') continue;
    for (let i = 0; i < 3; i++) {
      const u = (next() - 0.5) * w * 0.8;
      const v = (next() - 0.5) * d * 0.8;
      const bx = px + u * Math.cos(turn) + v * Math.sin(turn);
      const bz = pz - u * Math.sin(turn) + v * Math.cos(turn);
      const spin = next() * Math.PI;
      const side = new THREE.CylinderGeometry(0.7, 0.7, 1.2, 18, 1, true);
      side.rotateZ(Math.PI / 2);
      put('straw', side, bx, GROUND + 0.7, bz, spin);
      for (const end of [1, -1]) {
        const cap = new THREE.CircleGeometry(0.7, 18);
        cap.rotateY(end * Math.PI / 2);
        cap.translate(end * 0.6, 0, 0);
        put('strawEnds', cap, bx, GROUND + 0.7, bz, spin);
      }
    }
  }
  // The power line runs through the field on the right of the road, as in the photo:
  // slim square concrete poles, tapering to the top, with a metal cross arm.
  const poles = [];
  const poleX = ROAD_X + ROAD_EDGE + 11;
  for (let z = ROAD_START - 4; z > TOWN_Z + 12; z -= 30) {
    put('concrete', new THREE.CylinderGeometry(0.09, 0.17, 7, 4), poleX, GROUND + 3.5, z, Math.PI / 4);
    put('metal', new THREE.BoxGeometry(1.8, 0.08, 0.08), poleX, GROUND + 6.6, z);
    poles.push(z);
  }
  // Poplars along a stream by the track: a slim trunk and a tall crown of stacked
  // leafy clumps that narrows to the top. Two lone elms with wide crowns stand by the
  // dovecotes, on a short trunk that forks into branches.
  // A crown made of many small leaf clusters scattered through an ellipsoid, more of
  // them near the surface, so it reads as foliage rather than a few smooth balls.
  // Clusters higher up and on the outside are lighter (the sun is above).
  const crown = (x, y, z, rx, ry, rz, count, size, options = {}) => {
    for (let i = 0; i < count; i++) {
      const u = next() * Math.PI * 2;
      const v = Math.acos(2 * next() - 1);
      const r = Math.pow(next(), 0.35); // pushed towards the surface
      const dx = Math.sin(v) * Math.cos(u) * r * rx;
      const dy = Math.cos(v) * r * ry;
      const dz = Math.sin(v) * Math.sin(u) * r * rz;
      const s = size * (0.7 + next() * 0.6);
      const sun = Math.min(1, Math.max(0, 0.5 + dy / ry * 0.5) * (0.6 + r * 0.4));
      clump(x + dx, y + dy, z + dz, s, s * (0.75 + next() * 0.3), s, { detail: 1, sun, ...options });
    }
  };
  // A branch from (x0, y0, z0) to (x1, y1, z1).
  const branch = (x0, y0, z0, x1, y1, z1, r0, r1) => {
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const geometry = new THREE.CylinderGeometry(r1, r0, length, 5);
    geometry.translate(0, length / 2, 0);
    const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    put('wood', geometry, x0, y0, z0);
  };
  const poplar = (x, z, height) => {
    put('bark', new THREE.CylinderGeometry(0.07, 0.16, height * 0.85, 6), x, GROUND + height * 0.425, z);
    // Lombardy poplar: branches swept up against the trunk, a narrow spindle of leaves.
    const steps = 9;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const r = 0.95 * Math.sin(Math.PI * (0.15 + t * 0.8)) * (1 - t * 0.35);
      crown(x, GROUND + 1.4 + t * (height - 2), z, r, height / 14, r, 9, 0.3);
    }
    shadeAt(x, z, 1.4);
  };
  // The chopera: hybrid poplars planted in a grid, tall straight trunks bare up to
  // half their height and an oval crown on top, as they are grown for timber.
  const plantation = (x, z, height) => {
    put('bark', new THREE.CylinderGeometry(0.09, 0.2, height * 0.9, 7), x, GROUND + height * 0.45, z);
    // A few branches climbing out of the trunk into an open oval crown.
    const top = GROUND + height * 0.78;
    for (let b = 0; b < 4; b++) {
      const a = next() * Math.PI * 2;
      branch(x, GROUND + height * 0.55, z, x + Math.cos(a) * 1.0, top + next() * 0.8, z + Math.sin(a) * 1.0, 0.07, 0.03);
    }
    crown(x, top, z, 1.5, height * 0.2, 1.5, 34, 0.42);
    shadeAt(x, z, 1.6);
  };
  for (let row = 0; row < CHOPERA.rows; row++) {
    for (let col = 0; col < CHOPERA.columns; col++) {
      const x = CHOPERA.x + (col - (CHOPERA.columns - 1) / 2) * CHOPERA.step + (next() - 0.5) * 0.4;
      const z = CHOPERA.z + (row - (CHOPERA.rows - 1) / 2) * CHOPERA.step + (next() - 0.5) * 0.4;
      plantation(x, z, 10 + next() * 2.5);
    }
  }
  // A few slender Lombardy poplars along the track itself.
  for (let i = 0; i < 4; i++) poplar(-24 - i * 3.6, TRACK_Z + 2.2 + next() * 0.4, 7 + next() * 2);
  const elm = (x, z) => {
    put('wood', new THREE.CylinderGeometry(0.18, 0.28, 2.2, 7), x, GROUND + 1.1, z);
    for (const [dx, dz] of [[0.7, 0.2], [-0.6, -0.3], [0.1, -0.7]]) {
      const branch = new THREE.CylinderGeometry(0.06, 0.12, 1.5, 5);
      branch.translate(0, 0.75, 0);
      branch.rotateZ(-dx * 0.7);
      branch.rotateX(dz * 0.7);
      put('wood', branch, x, GROUND + 2, z);
    }
    // A broad, irregular crown: a main mass and side lobes over each branch.
    crown(x, GROUND + 3.6, z, 2.3, 1.4, 2.2, 46, 0.62);
    for (const [dx, dy, dz] of [[1.5, 3.0, 0.6], [-1.5, 3.1, -0.5], [0.4, 3.0, -1.5]]) {
      crown(x + dx, GROUND + dy, z + dz, 1.1, 0.8, 1.1, 12, 0.5);
    }
    shadeAt(x, z, 3);
  };
  elm(-20, -9);
  elm(24, -30);

  // The entrance of Villalpando on this road (see LANDMARKS).
  {
    // Water tower: a column holding an inverted cone, the "seta" of the photo.
    const [wx, wz] = LANDMARKS.waterTower;
    put('concrete', new THREE.CylinderGeometry(0.55, 0.7, 8.5, 14), wx, GROUND + 4.25, wz);
    put('concrete', new THREE.CylinderGeometry(3.1, 0.6, 2.2, 22), wx, GROUND + 9.6, wz);
    put('concrete', new THREE.CylinderGeometry(3.1, 3.1, 0.3, 22), wx, GROUND + 10.85, wz);
    shadeAt(wx, wz, 2);
    // Ruined brick tower: square, slightly tapered, with its top broken unevenly.
    const [bx, bz] = LANDMARKS.brickTower;
    put('brick', new THREE.CylinderGeometry(1.7, 1.95, 8, 4), bx, GROUND + 4, bz, Math.PI / 4);
    for (const [dx, dz, h] of [[-0.8, -0.8, 1.8], [0.8, -0.8, 0.9], [-0.8, 0.8, 1.3], [0, -1, 0.6]]) {
      put('brick', new THREE.BoxGeometry(1.05, h, 1.05), bx + dx, GROUND + 8 + h / 2, bz + dz);
    }
    put('dark', new THREE.BoxGeometry(0.4, 0.9, 0.1), bx, GROUND + 5.5, bz + 1.3); // an empty window
    put('cypress', new THREE.BoxGeometry(1.9, 0.2, 0.9), bx - 0.3, GROUND + 9.1, bz - 0.6); // weeds growing on top
    shadeAt(bx, bz, 3.2);
    // Farm sheds: long, low, brick walls and a grey fibre-cement roof.
    for (const [sx, sz] of LANDMARKS.sheds) {
      put('shedWalls', new THREE.BoxGeometry(9, 3, 5), sx, GROUND + 1.5, sz);
      const roof = new THREE.CylinderGeometry(3.1, 3.1, 9.4, 3, 1, false, Math.PI / 2, Math.PI);
      roof.rotateZ(Math.PI / 2);
      roof.scale(1, 0.32, 1);
      put('shedRoofs', roof, sx, GROUND + 3, sz);
    }
    // Solar panels: two rows tilted to the south.
    const [px, pz] = LANDMARKS.solar;
    for (const row of [0, 1]) {
      for (let k = 0; k < 6; k++) {
        const panel = new THREE.BoxGeometry(1.9, 0.06, 1.2);
        panel.rotateX(-0.55);
        put('panels', panel, px - 5 + k * 2, GROUND + 1.1, pz - 1.2 + row * 2.4);
        put('metal', new THREE.BoxGeometry(0.06, 1.0, 0.06), px - 5 + k * 2, GROUND + 0.5, pz - 1.2 + row * 2.4);
      }
    }
    // Cypresses of the cemetery: tall, dark and narrow.
    const [cx, cz] = LANDMARKS.cypresses;
    // Each one a short trunk and a column of leafy clumps narrowing to a point.
    for (let k = 0; k < 8; k++) {
      const x = cx - 7 + k * 2;
      const z = cz + (next() - 0.5) * 0.6;
      const h = 7 + next() * 2.5;
      put('wood', new THREE.CylinderGeometry(0.1, 0.16, 1.2, 6), x, GROUND + 0.6, z);
      // Dense and dark, widest a third of the way up and closing to a point.
      for (let i = 0; i < 16; i++) {
        const t = i / 15;
        const r = 0.7 * Math.min(1, 0.6 + t * 1.6) * (1 - t * 0.88);
        crown(x, GROUND + 0.9 + t * (h - 1.3), z, Math.max(r, 0.06), h / 16, Math.max(r, 0.06), 12, 0.34 * (1 - t * 0.55), { cypress: true });
      }
    }
  }

  const looks = {
    adobe: { color: '#ffffff', map: adobeMap, fallback: '#cfab80', side: THREE.DoubleSide },
    brick: { color: '#a95f40' },
    rubble: { color: '#b38f66' },
    bark: { color: '#9d9282' }, // poplar bark is pale grey
    lime: { color: '#efe6d3' },
    tiles: { color: '#ffffff', map: tileMap, fallback: '#a9654a', side: THREE.DoubleSide },
    dark: { color: '#3b2c22' },
    wood: { color: '#8a7560' },
    straw: { color: '#ffffff', map: strawSide, fallback: '#d9bf73' },
    strawEnds: { color: '#ffffff', map: strawEnd, fallback: '#dcc27c' },
    stone: { color: '#9a8a72' },
    eaves: { color: '#7d4634' },
    leaves: { color: '#ffffff', vertexColors: true },
    concrete: { color: '#c9c5bb' },
    metal: { color: '#8e9296' },
    panels: { color: '#2a3550' },
    cypress: { color: '#2f4a2c' },
    shedWalls: { color: '#cdbfa6' },
    shedRoofs: { color: '#8d8f90' },
  };
  for (const [key, list] of Object.entries(lists)) {
    const look = looks[key];
    const material = new THREE.MeshStandardMaterial({ color: look.map ? look.color : (look.fallback ?? look.color), map: look.map ?? null, vertexColors: look.vertexColors ?? false, roughness: 0.92, side: look.side ?? THREE.FrontSide, fog: false });
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    list.forEach((geometry) => geometry.dispose());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = `Campo · ${key}`;
    if (key === 'leaves') swayInTheBreeze(material, uniforms);
    land.add(mesh);
  }
  // The soft shade on the ground at the foot of dovecotes and trees.
  const shadeMap = paintTexture(THREE, 64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }, [1, 1]);
  if (shadeMap) {
    const shade = new THREE.Mesh(mergeGeometries(shades), new THREE.MeshBasicMaterial({ map: shadeMap, transparent: true, depthWrite: false, fog: false }));
    shade.name = 'Campo · sombras';
    land.add(shade);
  }
  shades.forEach((geometry) => geometry.dispose());
  // Three wires that sag a little between poles.
  const points = [];
  for (let i = 0; i + 1 < poles.length; i++) {
    for (const dx of [-0.8, 0, 0.8]) {
      for (let k = 0; k < 8; k++) {
        const a = k / 8;
        const b = (k + 1) / 8;
        const sag = (t) => GROUND + 6.7 - Math.sin(t * Math.PI) * 0.5;
        points.push(poleX + dx, sag(a), poles[i] + (poles[i + 1] - poles[i]) * a, poleX + dx, sag(b), poles[i] + (poles[i + 1] - poles[i]) * b);
      }
    }
  }
  const wires = new THREE.BufferGeometry();
  wires.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const line = new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ color: '#3a3530', fog: false }));
  line.name = 'Tendido eléctrico';
  land.add(line);
  root.add(land);
}

// Villalpando on the horizon, in flat colours pulled towards the haze so it reads
// as far away: rows of adobe and whitewashed houses with gabled tile roofs, the
// church of San Nicolás with its belfry and a stork's nest, Santa María with its
// spire, the Puerta de la Villa with its round crenellated towers over the road,
// a grain silo, a water tower and a line of poplars along the road.
// Every piece is collected per material and merged: a whole town in a few draw calls.
// The towns on the horizon. Every piece carries its colour in its vertices: a little
// darker on the sides, lighter on the roofs, and more lost in the haze the further back
// it stands, so the town reads in depth with a single draw call. Front windows light up
// at night (and now and then one goes on or off), the churches are floodlit, and over
// Villalpando the storks circle the tower of San Nicolás by day.
function farTown(THREE, root, seed, { name, x: townX, z: townZ, scale, turn = 0, haze: extra = 0, villalpando = true, onRoad = false }) {
  const town = new THREE.Group();
  town.name = name;
  // Local coordinates: x across, y up from the ground, the gate on the road at x = 0, +z towards the camera.
  town.position.set(townX, GROUND, townZ);
  town.scale.setScalar(scale);
  town.rotation.y = turn; // Villamayor looks back up the road, towards the camera's back
  const next = random(seed + 7);
  const pick = (list) => list[Math.floor(next() * list.length)];
  const ADOBE = ['#d2a473', '#c99a68', '#dcb383', '#be8f62', '#d8ae7c'];
  const LIME = ['#f2e6cf', '#ece0c6', '#f5ead6'];
  const BRICK = ['#b4684a', '#a75f44', '#bd7354'];
  const ROOF = ['#ad5f45', '#9c5640', '#b86a4c', '#8d5a46', '#a4614a'];
  const STONE = '#b08d66', DARK = '#4a3a2e', TREE = ['#5f7a45', '#6b8450', '#566f3f'];
  const parts = [], church = [], windows = [];
  const place = (list, colour, geometry, x, y, z, { rotateY = 0, rotateZ = 0, scale = [1, 1, 1] } = {}) => {
    geometry.scale(...scale);
    if (rotateZ) geometry.rotateZ(rotateZ);
    if (rotateY) geometry.rotateY(rotateY);
    geometry.translate(x, y, z);
    list.push([geometry, colour]);
  };
  const box = (colour, x, y, z, w, h, d, list = parts) => place(list, colour, new THREE.BoxGeometry(w, h, d), x, y + h / 2, z);
  const gable = (colour, x, y, z, w, d, h, list = parts) => place(list, colour, new THREE.CylinderGeometry(0.5, 0.5, 1, 3), x, y + h * 0.25, z, { rotateZ: Math.PI / 2, scale: [d * 1.15, w, h] });
  // Windows: small quads just in front of a façade; lit or dark is decided per window.
  const windowsOn = (x, z, w, h, rows) => {
    const across = Math.max(1, Math.round(w / 0.55));
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < across; k++) {
        if (next() < 0.25) continue;
        const wx = x - w / 2 + (k + 0.5) * (w / across);
        const wy = h * (rows === 1 ? 0.45 : r ? 0.72 : 0.32);
        windows.push({ geometry: new THREE.PlaneGeometry(0.16, 0.2).translate(wx, wy, z + 0.012), lit: next() < 0.55 });
      }
    }
  };
  const house = (x, z, w, h, d, { lime = next() < 0.4, brick = false, faceWindows = true } = {}) => {
    const wall = brick ? pick(BRICK) : lime ? pick(LIME) : pick(ADOBE);
    box(wall, x, 0, z, w, h, d);
    box(DARK, x, h - 0.04, z + d / 2 + 0.04, w + 0.08, 0.05, 0.08); // the shadow under the eaves
    if (next() < 0.35) place(parts, pick(ROOF), new THREE.ConeGeometry(0.72, 0.4, 4), x, h + 0.2, z, { rotateY: Math.PI / 4, scale: [w * 1.0, 1, d * 1.0] }); // a hipped roof
    else gable(pick(ROOF), x, h, z + 0.05, w, d, 0.42);
    if (h > 0.95 && next() < 0.45) box(DARK, x + w * 0.15, h * 0.62, z + d / 2 + 0.06, 0.32, 0.03, 0.1); // a balcony
    box(DARK, x - w * 0.2, 0, z + d / 2 + 0.008, 0.2, 0.34, 0.01); // the door
    if (next() < 0.35) box(brick ? DARK : pick(BRICK), x + w * 0.3 * (next() < 0.5 ? -1 : 1), h + 0.05, z - d * 0.1, 0.12, 0.38, 0.12); // a chimney
    if (faceWindows) windowsOn(x, z + d / 2, w, h, h > 0.8 ? 2 : 1);
  };

  // Where the road comes in, the first rows of houses leave a street as wide as the road.
  const street = onRoad ? ROAD_EDGE / scale + 0.4 : 0;
  const reach = villalpando ? 46 : 20; // half width of the town and its outskirts
  const core = villalpando ? 17 : 10; // half width of the dense centre
  // Rows from the front to the back of the town: z, base height, extra height.
  const rows = villalpando
    ? [[-0.9, 0.5, 0.5], [-2.4, 0.6, 0.7], [-4.1, 0.75, 0.9], [-6, 0.8, 1.0], [-8.2, 0.85, 1.1], [-10.6, 0.9, 1.0], [-13.2, 0.8, 0.9], [-16, 0.7, 0.8]]
    : [[-0.9, 0.45, 0.55], [-2.4, 0.6, 0.7], [-4.1, 0.7, 0.8], [-6.2, 0.7, 0.7], [-8.6, 0.6, 0.6]];
  rows.forEach(([z, height, more], row) => {
    const rowReach = (reach - row * 2.6 * next()) * (1 - row * 0.03); // back rows stop at different places
    for (let x = -rowReach; x < rowReach; x += 1.05 + next() * 0.85) {
      if (row < 2 && Math.abs(x) < street) continue; // the road goes into the town
      const out = Math.max(0, (Math.abs(x) - core) / (rowReach - core)); // 0 in the centre, 1 at the edge
      if (next() < out * 0.85) continue; // fewer houses towards the outskirts
      const w = 0.8 + next() * 1.0;
      const h = (height + next() * more) * (1 - out * 0.45);
      const d = 0.9 + next() * 0.4;
      const zz = z - next() * 0.5 - out * next() * 2;
      house(x, zz, w, h, d, { brick: next() < 0.12, faceWindows: row < 4 });
      // Trees in the yards between the rows, more of them in the back.
      if (next() < 0.12 + row * 0.03) {
        const r = 0.35 + next() * 0.35;
        place(parts, pick(TREE), new THREE.SphereGeometry(r, 7, 5), x + w / 2 + 0.3, h * 0.6 + r, zz - d * 0.6, { scale: [1, 1.25, 1] });
        box('#5a4632', x + w / 2 + 0.3, 0, zz - d * 0.6, 0.08, h * 0.6 + 0.1, 0.08);
      }
    }
  });
  // Farm sheds, walled corrals and threshing floors out in the fields, beyond the last houses.
  for (let i = 0; i < (villalpando ? 30 : 10); i++) {
    const side = next() < 0.5 ? -1 : 1;
    const x = side * (core + 2 + next() * (reach - core + 6));
    const z = 2 - next() * 14;
    if (Math.abs(x) < street + 2) continue;
    const roll = next();
    if (roll < 0.55) {
      const w = 2.2 + next() * 2.5;
      const h = 0.5 + next() * 0.35;
      box(pick(ADOBE), x, 0, z, w, h, 1.1);
      gable(next() < 0.5 ? '#8f8a7f' : pick(ROOF), x, h, z, w, 1.1, 0.3); // a long low shed, some with metal roofs
    } else if (roll < 0.85) {
      const w = 1.6 + next() * 1.6;
      for (const [dx, dz, ww, dd] of [[0, 0.6, w, 0.12], [0, -0.6, w, 0.12], [w / 2, 0, 0.12, 1.2], [-w / 2, 0, 0.12, 1.2]]) {
        box(pick(ADOBE), x + dx, 0, z + dz, ww, 0.32, dd); // a corral: four low adobe walls
      }
    } else {
      // A round straw stack and a bale or two beside a shed.
      place(parts, '#d9bf7c', new THREE.CylinderGeometry(0.5, 0.6, 0.7, 10), x, 0.35, z);
      place(parts, '#c9ab68', new THREE.ConeGeometry(0.55, 0.4, 10), x, 0.9, z);
    }
  }
  // Kitchen gardens on the edge of town: green and dug-over strips with a row of fruit trees.
  for (let k = 0; k < (villalpando ? 10 : 4); k++) {
    const side = next() < 0.5 ? -1 : 1;
    const x = side * (core * 0.6 + next() * core * 0.9);
    const z = 1.2 + next() * 1.6;
    if (Math.abs(x) < street + 1.5) continue;
    const w = 1.4 + next() * 1.6;
    box(next() < 0.6 ? '#6f8a4c' : '#8a6a48', x, 0, z, w, 0.04, 1.1);
    for (let t = 0; t < 3; t++) place(parts, pick(TREE), new THREE.SphereGeometry(0.22, 6, 4), x - w / 2 + 0.3 + t * (w - 0.6) / 2, 0.4, z - 0.6, { scale: [1, 1.2, 1] });
  }
  // Low adobe walls between the front houses.
  for (const [x, w] of [[-10, 3], [-4.5, 2.4], [4.2, 2.6], [10.5, 3.2]]) box(pick(ADOBE), x, 0, -0.35, w, 0.35, 0.18);

  // The church of the town (San Nicolás in Villalpando): nave, apse, a tall tower with
  // belfry openings and a stork's nest. It goes in its own mesh so it can be floodlit.
  const tower = [-8.8, -3.3];
  box(STONE, -6.2, 0, -3.3, 4.4, 1.7, 1.7, church);
  gable(pick(ROOF), -6.2, 1.7, -3.3, 4.4, 1.7, 0.7, church);
  place(church, STONE, new THREE.CylinderGeometry(0.85, 0.85, 1.5, 12, 1, false, 0, Math.PI), -4, 0.75, -3.3, { rotateY: Math.PI / 2 });
  // Tierra de Campos builds its towers in brick (mudéjar), in stages with blind arches.
  const BRICK_TOWER = '#b06a48';
  box(BRICK_TOWER, tower[0], 0, tower[1], 1.1, 4.3, 1.1, church);
  for (const y of [1.3, 2.3]) box('#8e5238', tower[0], y, tower[1], 1.16, 0.06, 1.16, church); // the cornices between stages
  for (const dx of [-0.25, 0.25]) box(DARK, tower[0] + dx, 1.6, tower[1] + 0.56, 0.16, 0.45, 0.01, church); // blind arches
  for (const [dx, dz] of [[0, 0.56], [0, -0.56], [0.56, 0], [-0.56, 0]]) box(DARK, tower[0] + dx, 3.4, tower[1] + dz, dz ? 0.36 : 0.02, 0.55, dz ? 0.02 : 0.36, church);
  box(STONE, tower[0], 4.3, tower[1], 1.25, 0.12, 1.25, church);
  place(church, '#5b4636', new THREE.CylinderGeometry(0.38, 0.32, 0.22, 10), tower[0], 4.53, tower[1]); // the nest

  if (villalpando) { // the gate, the second church, the silo and the poplars are Villalpando only
    // Santa María la Antigua: a smaller nave and a tower with a spire.
    box(STONE, 7.6, 0, -4.2, 3.2, 1.4, 1.5, church);
    gable(pick(ROOF), 7.6, 1.4, -4.2, 3.2, 1.5, 0.6, church);
    box(BRICK_TOWER, 9.6, 0, -4.2, 0.85, 3.1, 0.85, church);
    // A third brick tower further back in the town.
    box(BRICK_TOWER, 2.6, 0, -9.5, 0.95, 3.6, 0.95, church);
    box('#8e5238', 2.6, 2.2, -9.5, 1.0, 0.06, 1.0, church);
    for (const [dx, dz] of [[0, 0.48], [0.48, 0]]) box(DARK, 2.6 + dx, 2.8, -9.5 + dz, dz ? 0.3 : 0.02, 0.45, dz ? 0.02 : 0.3, church);
    gable(pick(ROOF), 2.6, 3.6, -9.5, 0.95, 0.95, 0.4, church);
    box(STONE, 4.8, 0, -9.5, 3.2, 1.3, 1.4, church);
    gable(pick(ROOF), 4.8, 1.3, -9.5, 3.2, 1.4, 0.55, church);
    place(church, pick(ROOF), new THREE.ConeGeometry(0.62, 1.0, 4), 9.6, 3.6, -4.2, { rotateY: Math.PI / 4 });
    // Puerta de la Villa: two round towers with merlons and the arch, beside the street.
    const gx = -street - 1.6;
    for (const side of [gx - 0.98, gx + 0.98]) {
      place(church, STONE, new THREE.CylinderGeometry(0.46, 0.5, 2.3, 16), side, 1.15, 0);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        box(STONE, side + Math.cos(a) * 0.4, 2.3, Math.sin(a) * 0.4, 0.16, 0.2, 0.16, church);
      }
    }
    box(STONE, gx, 1.35, 0, 1.3, 0.75, 0.8, church);
    for (const dx of [-0.45, 0, 0.45]) box(STONE, gx + dx, 2.1, 0, 0.18, 0.2, 0.8, church);
    box(DARK, gx, 0, 0.41, 0.95, 1.35, 0.02, church); // the shade under the arch
    // A grain silo and a water tower, the tallest shapes of Tierra de Campos.
    box('#e9e2d2', 12.4, 0, -2.6, 1.6, 3.4, 1.6);
    for (const [dx, r, h] of [[1.6, 0.42, 2.6], [2.5, 0.42, 2.6], [3.4, 0.38, 2.2]]) {
      place(parts, '#d9d6cf', new THREE.CylinderGeometry(r, r, h, 12), 12.4 + dx, h / 2, -2.4);
      place(parts, '#bcb8ae', new THREE.ConeGeometry(r, 0.3, 12), 12.4 + dx, h + 0.15, -2.4); // the cooperative's silos
    }
    box('#ddd5c4', 12.4, 3.4, -2.6, 0.8, 0.9, 0.8);
    box(STONE, -14, 0, -1.5, 0.24, 1.9, 0.24);
    place(parts, STONE, new THREE.CylinderGeometry(0.55, 0.38, 0.65, 16), -14, 2.2, -1.5);
    // Poplars along the road before the gate.
    for (let z = 1.6; z < 8; z += 1.3) {
      for (const side of [-street, street]) place(parts, pick(TREE), new THREE.ConeGeometry(0.32, 2.6, 6), side, 1.3, z + (side > 0 ? 0.5 : 0));
    }
  }

  // Bake colour, shade and haze into the vertices, then merge.
  const haze = new THREE.Color(HORIZON);
  const tmp = new THREE.Color();
  const bake = (list, depthHaze = 0.032) => {
    const geometries = list.map(([geometry, hex]) => {
      const position = geometry.attributes.position, normal = geometry.attributes.normal;
      const colours = new Float32Array(position.count * 3);
      const base = new THREE.Color(hex);
      for (let k = 0; k < position.count; k++) {
        const ground = 0.86 + 0.14 * Math.min(1, position.getY(k) / 1.2); // walls darker at the foot, with damp and dust
        const shade = (0.74 + 0.22 * Math.max(0, normal.getZ(k)) + 0.18 * Math.max(0, normal.getY(k)) - 0.06 * Math.abs(normal.getX(k))) * ground;
        const amount = Math.min(0.93, 0.36 + extra + Math.max(0, -position.getZ(k)) * depthHaze);
        tmp.copy(base).multiplyScalar(shade).lerp(haze, amount).toArray(colours, k * 3);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      return geometry;
    });
    const merged = mergeGeometries(geometries);
    geometries.forEach((geometry) => geometry.dispose());
    return merged;
  };
  // The houses are tinted by hand too: at night the street lamps keep a faint warm light on the walls.
  const houseMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  houseMaterial.userData.noTint = true;
  const houses = new THREE.Mesh(bake(parts), houseMaterial);
  houses.name = 'Pueblo · casas';
  // The churches and the gate are tinted by hand: by day like the rest, at night floodlit.
  const churchMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  churchMaterial.userData.noTint = true;
  const churchMesh = new THREE.Mesh(bake(church, 0.02), churchMaterial);
  churchMesh.name = 'Pueblo · iglesia';
  // Windows: dark glass by day; warm at night, each one lit or not.
  const WARM = [1, 0.72, 0.36], DIM = [0.05, 0.045, 0.04];
  const windowGeometry = mergeGeometries(windows.map(({ geometry, lit }) => {
    const colour = new Float32Array(geometry.attributes.position.count * 3);
    for (let k = 0; k < colour.length; k += 3) colour.set(lit ? WARM : DIM, k);
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    return geometry;
  }));
  windows.forEach(({ geometry }) => geometry.dispose());
  const windowMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  windowMaterial.userData.noTint = true;
  const windowMesh = new THREE.Mesh(windowGeometry, windowMaterial);
  windowMesh.name = 'Pueblo · ventanas';
  town.add(houses, churchMesh, windowMesh);

  // Storks circling the tower of San Nicolás by day (a white body, black wing tips).
  let storks = null;
  if (villalpando) {
    const bird = mergeGeometries([
      new THREE.BoxGeometry(0.06, 0.05, 0.28),
      new THREE.BoxGeometry(0.55, 0.012, 0.09).translate(0, 0.01, 0),
    ]);
    storks = new THREE.InstancedMesh(bird, new THREE.MeshBasicMaterial({ color: '#f4f1ea', fog: false }), 3);
    storks.name = 'Cigüeñas';
    storks.frustumCulled = false;
    town.add(storks);
  }
  root.add(town);

  const glow = new THREE.Color('#a8784a'); // warm floodlight on stone, not a flat gold cut-out
  const lamplight = new THREE.Color('#33261a'); // what the street lamps leave on the walls
  const dayTint = new THREE.Color(1, 1, 1);
  const dummy = new THREE.Object3D();
  const litWindows = windows.map((w) => w.lit);
  const colourAttribute = windowGeometry.attributes.color;
  let nextSwitch = 2;
  return {
    town,
    update({ night = 0, tint = dayTint, time = 0, still = false }) {
      // Floodlit churches: the tint of the hour, warmed towards gold as night falls.
      churchMaterial.color.copy(tint).lerp(glow, night * 0.42);
      houseMaterial.color.copy(tint).lerp(lamplight, night * 0.8);
      windowMaterial.color.setScalar(0.3 + night * 1.5).multiply(night > 0.5 ? dayTint : tint);
      // Now and then, after dark, somebody switches a light on or off.
      if (night > 0.3 && !still && time > nextSwitch && litWindows.length) {
        nextSwitch = time + 0.8 + next() * 2.2;
        const k = Math.floor(next() * litWindows.length);
        litWindows[k] = !litWindows[k];
        for (let v = 0; v < 4; v++) colourAttribute.setXYZ(k * 4 + v, ...(litWindows[k] ? WARM : DIM));
        colourAttribute.needsUpdate = true;
      }
      if (storks) {
        storks.visible = night < 0.4;
        storks.material.color.copy(tint);
        for (let k = 0; k < 3; k++) {
          const a = (still ? 0 : time) * (0.22 + k * 0.05) + k * 2.1;
          const r = 1.6 + k * 0.9;
          dummy.position.set(tower[0] + Math.cos(a) * r, 5.4 + k * 0.5 + Math.sin(a * 1.7) * 0.2, tower[1] + Math.sin(a) * r);
          dummy.rotation.set(0, -a, Math.sin(a * 3) * 0.3);
          dummy.updateMatrix();
          storks.setMatrixAt(k, dummy.matrix);
        }
        storks.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

// What each thing on the road is, for the card that opens when it is clicked.
const SIGN_INFO = {
  deer: ['P-24 · Deer crossing', 'Warning triangle for wild animals crossing. Roe deer cross these open fields at dusk, so the road warns drivers before the town.'],
  50: ['R-301 · Speed limit 50', 'Past the town sign the limit drops from 90 to 50: the road is about to become a street.'],
  90: ['R-301 · Speed limit 90', 'For those leaving Villalpando: back on the open road, the limit of a conventional road is 90 km/h.'],
  'no-overtaking': ['R-305 · No overtaking', 'Close to the town and the junction there is no room to pass: overtaking is forbidden from here on.'],
  'junction-right': ['P-1b · Junction ahead', 'Warning of a side road joining from the right: the dirt and farm tracks that reach the road near the town.'],
  'junction-left': ['P-1c · Junction ahead', 'The same warning for the other direction: a side road joins from the left.'],
};
const LANDMARK_INFO = [
  { at: () => [...LANDMARKS.waterTower, 9], size: [6, 11, 6], distance: 18, title: 'Water tower', text: 'The mushroom-shaped water tank at the entrance of the town: a tall concrete column with the tank on top. From the road it is the first thing you see of Villalpando.' },
  { at: () => [...LANDMARKS.brickTower, 4], size: [3.5, 8.5, 3.5], distance: 14, title: 'Old brick tower', text: 'A ruined square tower of brick. In Tierra de Campos there is no stone, so churches, towers and walls were built in brick and rammed earth.' },
  { at: () => [...LANDMARKS.solar, 1], size: [12, 2.5, 4], distance: 14, title: 'Solar panels', text: 'A row of solar panels on the edge of the town: the new crop of the plain, next to the wheat.' },
  ...DOVECOTES.map(([x, z, kind]) => ({ at: () => [x, z, 2], size: [4.5, 4.5, 4.5], distance: 10, title: kind === 'ruin' ? 'Fallen dovecote' : 'Dovecote (palomar)', text: kind === 'ruin' ? 'Many dovecotes are abandoned: once the roof goes, the rain melts the rammed-earth walls and they slowly fall back into the field.' : 'The adobe dovecote is the emblem of Tierra de Campos. Pigeons gave meat and their droppings (palomina) fertilised the fields.' })),
];

// Invisible boxes that catch the click; the raycaster also hits objects that are not drawn.
function infoTargets(THREE, root) {
  const group = new THREE.Group();
  group.name = 'Zonas para pulsar';
  const hidden = new THREE.MeshBasicMaterial();
  const targets = [];
  const add = (position, size, info) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(...size), hidden);
    box.position.copy(position);
    box.visible = false;
    box.userData.info = info;
    group.add(box);
    targets.push(box);
  };
  for (const [z, kind, side] of TRAFFIC_SIGNS) {
    const [title, text] = SIGN_INFO[kind];
    add(new THREE.Vector3(ROAD_X + side * (SIGN_X - ROAD_X), GROUND + 1.8, z), [1.4, 1.6, 0.6], { title, text, focus: new THREE.Vector3(ROAD_X + side * (SIGN_X - ROAD_X), GROUND + 1.85, z), distance: 3.2 });
  }
  for (const item of LANDMARK_INFO) {
    const [x, z, y] = item.at();
    add(new THREE.Vector3(x, GROUND + item.size[1] / 2, z), item.size, { title: item.title, text: item.text, focus: new THREE.Vector3(x, GROUND + y, z), distance: item.distance });
  }
  root.add(group);
  return targets;
}

// Traffic on the road. A small pool of vehicles in both lanes: an ordinary trickle
// even in silence (a car every few seconds, like a quiet national road), and a strong
// beat sends one more. Each vehicle is a handful of merged meshes (paint, glass,
// tyres, lights) so a full road stays cheap. Spain drives on the right: towards
// Villalpando (-z) in the +x lane, back to Villamayor in the -x lane.
export const TRAFFIC = { pool: 10, gap: [3.5, 9], beatGap: 1.6, spacing: 12, fade: 4 };
// How busy the road is through the day (1 = an ordinary weekday morning). Rush hours
// when people go to work, come home to eat and go back, and leave work; almost nobody
// in the small hours. Designed from how a national road near a town behaves, not measured.
const TRAFFIC_DAY = [[0, 0.06], [5, 0.06], [6.5, 0.5], [7.5, 2.4], [9, 2.4], [9.8, 1.0], [13.3, 1.0], [14, 2.0], [15.3, 2.0], [16, 0.9], [17.8, 0.9], [18.5, 2.2], [19.8, 2.2], [20.6, 0.7], [22.5, 0.3], [24, 0.06]];
export function trafficRate(hour) {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 12;
  for (let k = 1; k < TRAFFIC_DAY.length; k++) {
    const [h1, r1] = TRAFFIC_DAY[k];
    if (h <= h1) {
      const [h0, r0] = TRAFFIC_DAY[k - 1];
      return r0 + (r1 - r0) * ((h - h0) / (h1 - h0));
    }
  }
  return TRAFFIC_DAY[0][1];
}
const VEHICLES = [
  { kind: 'car', paint: '#b3262a', speed: 17 },
  { kind: 'car', paint: '#d9d6cf', speed: 19 },
  { kind: 'car', paint: '#1f3d6b', speed: 18 },
  { kind: 'car', paint: '#2b2b2b', speed: 21 },
  { kind: 'van', paint: '#eceae4', speed: 15 },
  { kind: 'car', paint: '#6f7a3a', speed: 16 },
  { kind: 'tractor', paint: '#2f7d3a', speed: 7 },
  { kind: 'car', paint: '#8c8f93', speed: 20 },
  { kind: 'car', paint: '#f0f0ec', speed: 18 },
  { kind: 'reblan', paint: '#2a62b8', speed: 15 }, // the van of Reblán, the shop in Villalpando
];
// The livery of the Reblán van, from a photo of the real one (a Trafic-type van):
// white cab, blue body with white sweeps, and «REBLÁN» big on the sides and the back
// doors, with «Venta y reparación de electrodomésticos · Todas las marcas».
const REBLAN_BLUE = '#1f3c9a';
function letter(g, text, x, y, size) {
  g.font = `900 ${size}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.16; g.strokeStyle = '#ffffff'; g.strokeText(text, x, y);
  g.fillStyle = '#c8202a'; g.fillText(text, x, y);
}
function canvasTexture(THREE, width, height, draw) {
  if (typeof document === 'undefined') return null; // unit tests run without a DOM
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
// One side of the body, 4.4 m long and 1.6 m tall. frontRight: the cab is at the right of the image.
function reblanSide(THREE, frontRight) {
  return canvasTexture(THREE, 2048, 744, (g, W, H) => {
    const X = (x) => (frontRight ? x : W - x); // mirror the drawing, never the words
    const cab = 0.7 * W; // the cab starts 70 % of the way to the front
    g.fillStyle = REBLAN_BLUE; g.fillRect(0, 0, W, H);
    // The white cab, with its window and the door line.
    g.fillStyle = '#f2f4f6';
    g.beginPath(); g.moveTo(X(cab - 60), 0); g.lineTo(X(W), 0); g.lineTo(X(W), H); g.lineTo(X(cab - 200), H); g.closePath(); g.fill();
    g.fillStyle = '#1b2430';
    g.beginPath(); g.moveTo(X(cab + 40), 60); g.lineTo(X(W - 150), 60); g.lineTo(X(W - 30), 300); g.lineTo(X(cab + 40), 300); g.closePath(); g.fill();
    g.strokeStyle = '#c9ced4'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(X(cab + 20), 40); g.lineTo(X(cab + 10), H - 60); g.stroke();
    g.fillStyle = '#8b939c'; g.fillRect(Math.min(X(cab + 70), X(cab + 150)), 360, 80, 14); // the handle
    // The white sweeps across the blue, as on the real van.
    g.strokeStyle = '#ffffff'; g.lineCap = 'round';
    for (const [y0, y1, width] of [[H * 0.9, H * 0.12, 26], [H * 0.98, H * 0.36, 12]]) {
      g.lineWidth = width;
      g.beginPath(); g.moveTo(X(40), y0); g.bezierCurveTo(X(W * 0.3), y0 - 30, X(W * 0.48), y1 + 160, X(cab - 80), y1); g.stroke();
    }
    g.fillStyle = 'rgb(0 0 0 / 0.25)'; g.fillRect(0, H - 70, W, 70); // the dark sill
    const middle = frontRight ? cab * 0.48 : W - cab * 0.48;
    letter(g, 'REBLÁN', middle, H * 0.33, 230);
    g.fillStyle = '#ffffff'; g.textAlign = 'center';
    g.font = '700 50px Arial, sans-serif';
    g.fillText('VENTA Y REPARACIÓN DE ELECTRODOMÉSTICOS', middle, H * 0.6);
    g.font = 'italic 800 56px Arial, sans-serif';
    g.fillText('TODAS LAS MARCAS', middle, H * 0.72);
  });
}
function reblanBack(THREE) {
  return canvasTexture(THREE, 1024, 860, (g, W, H) => {
    g.fillStyle = REBLAN_BLUE; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1b2430'; g.fillRect(70, 50, 400, 190); g.fillRect(W - 470, 50, 400, 190); // rear windows
    g.fillStyle = '#0f1d55'; g.fillRect(W / 2 - 4, 0, 8, H); // the gap between the two doors
    g.strokeStyle = '#ffffff'; g.lineWidth = 22; g.lineCap = 'round';
    g.beginPath(); g.moveTo(40, H * 0.78); g.bezierCurveTo(W * 0.35, H * 0.7, W * 0.6, H * 0.95, W - 30, H * 0.88); g.stroke();
    letter(g, 'REBLÁN', W / 2, H * 0.44, 190);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = '700 38px Arial, sans-serif';
    g.fillText('VENTA Y REPARACIÓN DE ELECTRODOMÉSTICOS', W / 2, H * 0.6);
    g.fillStyle = '#f4f4f0'; g.fillRect(W / 2 - 130, H - 150, 260, 60); // the plate, left blank
    g.fillStyle = 'rgb(0 0 0 / 0.3)'; g.fillRect(0, H - 60, W, 60);
  });
}
// The pool of light a pair of headlights throws on the road: bright and narrow by the
// car, wider and fading further ahead.
function beamTexture(THREE) {
  return canvasTexture(THREE, 128, 512, (g, W, H) => {
    const fade = g.createLinearGradient(0, H, 0, 0);
    fade.addColorStop(0, 'rgb(255 255 255 / 0.55)'); // softer right in front of the car
    fade.addColorStop(0.12, 'rgb(255 255 255 / 0.9)');
    fade.addColorStop(0.5, 'rgb(255 255 255 / 0.35)');
    fade.addColorStop(1, 'rgb(255 255 255 / 0)');
    g.fillStyle = fade;
    g.beginPath(); g.moveTo(W * 0.32, H); g.lineTo(W * 0.68, H); g.lineTo(W, 0); g.lineTo(0, 0); g.closePath(); g.fill();
    g.globalCompositeOperation = 'destination-in'; // soften the sides of the cone
    const sides = g.createLinearGradient(0, 0, W, 0);
    sides.addColorStop(0, 'rgb(0 0 0 / 0)'); sides.addColorStop(0.3, '#000'); sides.addColorStop(0.7, '#000'); sides.addColorStop(1, 'rgb(0 0 0 / 0)');
    g.fillStyle = sides; g.fillRect(0, 0, W, H);
  });
}
// A soft glare on each lamp, so a car at night reads as two lights and not a dark box.
const GLARE_VERTEX = `attribute vec3 aColor;
attribute float aSize;
uniform float uAlpha;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * 260.0 / -mv.z, 2.0, 70.0) * uPixelRatio;
  vColor = aColor;
  vAlpha = uAlpha;
}`;
const GLARE_FRAGMENT = `varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = smoothstep(0.35, 0.0, d);
  float halo = exp(-d * d * 4.0) * 0.45;
  gl_FragColor = vec4(vColor * (core * 1.6 + halo), (core + halo) * vAlpha);
}`;
function vehicleMesh(THREE, spec, shared) {
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const group = new THREE.Group();
  group.name = 'Coche';
  let paint, glass, tyres, heads, tails;
  const reblan = spec.kind === 'reblan';
  if (reblan) {
    // One volume from the bumper to the back doors, a short bonnet and a raked windscreen.
    paint = [box(1.96, 1.55, 4.4, 0, 1.28, 0.3), box(1.92, 0.62, 0.62, 0, 0.82, -2.21), box(1.9, 0.1, 4.3, 0, 2.07, 0.35)];
    glass = [new THREE.BoxGeometry(1.78, 0.04, 0.9).rotateX(-0.95).translate(0, 1.63, -2.17)];
    const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16).rotateZ(Math.PI / 2);
    tyres = [[-0.86, -1.55], [0.86, -1.55], [-0.86, 1.6], [0.86, 1.6]].map(([x, z]) => wheel.clone().translate(x, 0.36, z));
    tyres.push(box(2.0, 0.26, 0.2, 0, 0.5, -2.54), box(2.0, 0.24, 0.16, 0, 0.5, 2.55)); // black bumpers
    heads = [-0.68, 0.68].map((x) => box(0.42, 0.16, 0.05, x, 1.0, -2.53));
    tails = [-0.92, 0.92].map((x) => box(0.12, 0.55, 0.05, x, 1.25, 2.52)); // tall tail lights on the rear pillars
  } else if (spec.kind === 'tractor') {
    paint = [box(1.5, 0.9, 2.6, 0, 1.0, 0.2), box(1.3, 0.08, 1.3, 0, 2.55, 0.9)];
    glass = [box(1.25, 1.05, 1.2, 0, 1.95, 0.9)];
    const big = new THREE.CylinderGeometry(0.75, 0.75, 0.45, 14).rotateZ(Math.PI / 2);
    const small = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12).rotateZ(Math.PI / 2);
    tyres = [big.clone().translate(-0.95, 0.75, 1.0), big.clone().translate(0.95, 0.75, 1.0), small.clone().translate(-0.8, 0.42, -1.0), small.clone().translate(0.8, 0.42, -1.0)];
    heads = [box(0.25, 0.14, 0.04, -0.45, 1.25, -1.11), box(0.25, 0.14, 0.04, 0.45, 1.25, -1.11)];
    tails = [box(0.18, 0.1, 0.04, -0.6, 1.1, 1.51), box(0.18, 0.1, 0.04, 0.6, 1.1, 1.51)];
  } else {
    const van = spec.kind === 'van' || spec.kind === 'reblan';
    const length = van ? 4.9 : 4.2;
    // A van: a tall cargo box at the back and a lower cab with a windscreen at the front (-z).
    paint = van
      ? [box(1.95, 1.75, 3.3, 0, 1.3, 0.75), box(1.9, 0.75, 1.55, 0, 0.72, -1.65), box(1.86, 0.5, 1.0, 0, 1.33, -1.35)]
      : [box(1.75, 0.6, length, 0, 0.55, 0), box(1.5, 0.06, 1.9, 0, 1.4, 0.3)];
    glass = van
      ? [box(1.7, 0.48, 0.05, 0, 1.36, -1.86), box(1.88, 0.4, 0.8, 0, 1.38, -1.35)]
      : [box(1.55, 0.55, 2.2, 0, 1.1, 0.25)];
    const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateZ(Math.PI / 2);
    const axle = length / 2 - 0.75;
    tyres = [[-0.82, -axle], [0.82, -axle], [-0.82, axle], [0.82, axle]].map(([x, z]) => wheel.clone().translate(x, 0.33, z));
    heads = [-0.6, 0.6].map((x) => box(0.35, 0.14, 0.04, x, 0.65, -length / 2 - 0.01));
    tails = [-0.6, 0.6].map((x) => box(0.35, 0.14, 0.04, x, 0.65, length / 2 + 0.01));
  }
  const paintMaterial = new THREE.MeshStandardMaterial({ color: reblan ? '#f2f4f6' : spec.paint, roughness: 0.4, metalness: spec.kind === 'tractor' ? 0.05 : 0.3 });
  // Each vehicle has its own copies of the materials so it can fade in and out alone.
  const own = { glass: shared.glass.clone(), tyre: shared.tyre.clone(), lamp: shared.lamp.clone(), tail: shared.tail.clone() };
  const sets = [[paint, paintMaterial], [glass, own.glass], [tyres, own.tyre], [heads, own.lamp], [tails, own.tail]];
  if (reblan) {
    // The livery, just outside the body (half-width 0.98): one texture per side and the back doors.
    const side = (x, turn) => new THREE.PlaneGeometry(4.4, 1.6).rotateY(turn).translate(x, 1.28, 0.3);
    const livery = (map) => new THREE.MeshStandardMaterial({ map, color: '#ffffff', roughness: 0.45, metalness: 0.15 });
    own.right = livery(reblanSide(THREE, true));
    own.left = livery(reblanSide(THREE, false));
    own.back = livery(reblanBack(THREE));
    sets.push([[side(0.99, Math.PI / 2)], own.right], [[side(-0.99, -Math.PI / 2)], own.left], [[new THREE.PlaneGeometry(1.9, 1.6).translate(0, 1.28, 2.511)], own.back]);
  }
  group.userData.materials = [paintMaterial, ...Object.values(own)];
  // Where the lamps are, for the glare and the beam (taken before the parts are merged).
  const centre = (g) => { g.computeBoundingBox(); return g.boundingBox.getCenter(new THREE.Vector3()); };
  const lamps = [...heads.map((g) => [centre(g), [1, 0.93, 0.78], 1.0]), ...tails.map((g) => [centre(g), [1, 0.12, 0.08], 0.6])];
  const frontZ = Math.min(...heads.map((g) => centre(g).z));
  for (const [parts, material] of sets) {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = material === paintMaterial || material === own.tyre;
    group.add(mesh);
    for (const g of parts) g.dispose();
  }
  const beamMaterial = new THREE.MeshBasicMaterial({ map: beamTexture(THREE), color: '#ffe3b3', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  // Dipped headlights reach about 30 m: a bright cone on the lane and a wide, faint spill
  // over the verges, so at night you can see the road ahead of every car.
  beamMaterial.userData.noTint = true; // its own light: the night must not darken it
  const beam = new THREE.Mesh(mergeGeometries([
    new THREE.PlaneGeometry(4.8, 30).rotateX(-Math.PI / 2).translate(0, 0.04, frontZ - 15.2),
    new THREE.PlaneGeometry(9, 14).rotateX(-Math.PI / 2).translate(0, 0.035, frontZ - 7.2),
  ]), beamMaterial);
  beam.name = 'Faros';
  beam.renderOrder = 2;
  const glareGeometry = new THREE.BufferGeometry();
  glareGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap(([c]) => [c.x, c.y, c.z]), 3));
  glareGeometry.setAttribute('aColor', new THREE.Float32BufferAttribute(lamps.flatMap(([, colour]) => colour), 3));
  glareGeometry.setAttribute('aSize', new THREE.Float32BufferAttribute(lamps.map(([, , size]) => size), 1));
  const glareMaterial = new THREE.ShaderMaterial({ uniforms: { uAlpha: { value: 0 }, uPixelRatio: { value: 1 } }, vertexShader: GLARE_VERTEX, fragmentShader: GLARE_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const glare = new THREE.Points(glareGeometry, glareMaterial);
  glare.name = 'Brillo de los faros';
  glare.frustumCulled = false;
  group.add(beam, glare);
  group.userData.night = { beam: beamMaterial, glare: glareMaterial };
  group.userData.paint = paintMaterial;
  return group;
}
function passingTraffic(THREE, root, seed = 7) {
  let state = seed >>> 0;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  const shared = {
    glass: new THREE.MeshStandardMaterial({ color: '#25303a', roughness: 0.1, metalness: 0.5 }),
    tyre: new THREE.MeshStandardMaterial({ color: '#1b1b1b', roughness: 0.9 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#fff1c2', emissiveIntensity: 1.2 }),
    tail: new THREE.MeshStandardMaterial({ color: '#7a0d0d', emissive: '#ff2a1a', emissiveIntensity: 0.8 }),
  };
  const vehicles = VEHICLES.slice(0, TRAFFIC.pool).map((spec) => {
    const mesh = vehicleMesh(THREE, spec, shared);
    mesh.visible = false;
    root.add(mesh);
    return { spec, mesh, towardsTown: true, z: 0 };
  });
  // From inside Villamayor de Campos all the way into the streets of Villalpando, and
  // back. A vehicle is born and ends between the houses, where the town itself hides
  // it: on the road you see it get smaller and lose itself in the haze, as a real car
  // does, and the short fade only happens behind the walls.
  const INTO_TOWN = 6; // metres past the edge of each town
  const enter = (towardsTown) => (towardsTown ? VILLAMAYOR_Z + INTO_TOWN : TOWN_Z - INTO_TOWN);
  const leave = (towardsTown) => (towardsTown ? TOWN_Z - INTO_TOWN : VILLAMAYOR_Z + INTO_TOWN);
  function fade(v) {
    const along = Math.min(Math.abs(v.z - enter(v.towardsTown)), Math.abs(v.z - leave(v.towardsTown)));
    const alpha = Math.min(1, Math.max(0, along / TRAFFIC.fade));
    v.alpha = alpha;
    const solid = alpha >= 1;
    for (const m of v.mesh.userData.materials) {
      if (m.transparent !== !solid) { m.transparent = !solid; m.needsUpdate = true; }
      m.opacity = alpha;
      m.depthWrite = solid;
    }
  }
  // Nobody enters a lane on top of the last vehicle that entered it.
  const laneFree = (towardsTown) => vehicles.every((v) => !v.mesh.visible || v.towardsTown !== towardsTown || Math.abs(v.z - enter(towardsTown)) > TRAFFIC.spacing);
  let nextTrickle = 1.5, sinceBeat = Infinity, pixelRatio = 1;
  let launched = 0;
  // The first frames draw every vehicle once, invisible, so the GPU has them all from
  // the start: later arrivals never add geometry in the middle of a song.
  let warm = 2;
  function launch() {
    const idle = vehicles.filter((v) => !v.mesh.visible);
    if (!idle.length) return false;
    const towardsTown = random() < 0.5;
    if (!laneFree(towardsTown)) return false;
    // The Reblán van is the first on the road and comes back often (one trip in three).
    const van = idle.find((o) => o.spec.kind === 'reblan');
    const v = van && (!launched || random() < 0.33) ? van : idle[Math.floor(random() * idle.length)];
    launched += 1;
    v.towardsTown = towardsTown;
    v.z = enter(towardsTown);
    v.speed = undefined;
    v.mesh.position.set(ROAD_X + (towardsTown ? LANE / 2 : -LANE / 2), GROUND, v.z);
    v.mesh.rotation.y = towardsTown ? 0 : Math.PI;
    v.mesh.visible = true;
    fade(v);
    return true;
  }
  return {
    vehicles,
    get moving() { return vehicles.filter((v) => v.mesh.visible).length; },
    resize(ratio) { pixelRatio = ratio; },
    update(beat, delta, still, light = 1, hour = 12) {
      const rate = trafficRate(hour);
      const dt = Math.min(Math.max(Number.isFinite(delta) ? delta : 0, 0), 0.1);
      if (warm > 0) {
        warm -= 1;
        for (const v of vehicles) {
          v.mesh.visible = warm > 0;
          v.mesh.position.set(ROAD_X, GROUND, 0);
          for (const m of v.mesh.userData.materials) { m.transparent = true; m.opacity = 0; m.depthWrite = false; m.needsUpdate = true; }
        }
        return;
      }
      if (still) { for (const v of vehicles) v.mesh.visible = false; return; }
      nextTrickle -= dt; sinceBeat += dt;
      if (nextTrickle <= 0) { launch(); nextTrickle = (TRAFFIC.gap[0] + random() * (TRAFFIC.gap[1] - TRAFFIC.gap[0])) / rate; }
      nextTrickle = Math.min(nextTrickle, TRAFFIC.gap[1] / rate); // a rush hour starting brings cars soon
      // The music adds cars too, but at night the road stays quiet.
      if (beat > 0.85 && sinceBeat >= TRAFFIC.beatGap / Math.min(1, rate) && launch()) sinceBeat = 0;
      // Headlights matter more at dusk and at night.
      const night = 1 - (Number.isFinite(light) ? light : 1);
      // Front vehicles first, so whoever follows reacts to where the one ahead really is.
      const order = vehicles.filter((v) => v.mesh.visible).sort((a, b) => Math.abs(b.z - enter(b.towardsTown)) - Math.abs(a.z - enter(a.towardsTown)));
      for (const v of order) {
        const [, , , lamp, tail] = v.mesh.userData.materials;
        lamp.emissiveIntensity = 1.2 + night * 2.5;
        tail.emissiveIntensity = 0.8 + night * 1.6;
        // Lights on from dusk: the beam on the road and the glare on the lamps.
        const lit = Math.min(1, night * 1.4) * (v.alpha ?? 1);
        v.mesh.userData.night.beam.opacity = lit * 0.42;
        v.mesh.userData.night.glare.uniforms.uAlpha.value = lit;
        v.mesh.userData.night.glare.uniforms.uPixelRatio.value = pixelRatio;
        // Keep a safe distance from the vehicle ahead in the same lane (the tractor holds people up).
        // It brakes for the real speed of the one ahead (which may itself be stuck behind the
        // tractor), speeds up and slows down gently, and never gets closer than SAFE metres.
        const SAFE = 7, FOLLOW = 14;
        const dir = v.towardsTown ? -1 : 1;
        let leader = null, gap = Infinity;
        for (const o of vehicles) {
          if (o === v || !o.mesh.visible || o.towardsTown !== v.towardsTown) continue;
          const d = (o.z - v.z) * dir;
          if (d >= 0 && d < gap) { gap = d; leader = o; }
        }
        let wanted = v.spec.speed;
        if (leader && gap < FOLLOW) wanted = Math.min(wanted, (leader.speed ?? leader.spec.speed) * Math.max(0, (gap - SAFE) / (FOLLOW - SAFE) * 1.5));
        v.speed = v.speed ?? wanted;
        const change = (wanted > v.speed ? 4 : 9) * dt; // m/s²: gentle to speed up, firmer to brake
        v.speed += Math.max(-change, Math.min(change, wanted - v.speed));
        let step = v.speed * dt;
        if (leader) step = Math.min(step, Math.max(0, gap - SAFE));
        v.z += dir * step;
        v.mesh.position.z = v.z;
        fade(v);
        if (v.towardsTown ? v.z < leave(true) : v.z > leave(false)) v.mesh.visible = false;
      }
    },
  };
}

export function createVisualizer({ scene, THREE, features, options = {} }) {
  const root = new THREE.Group();
  root.name = 'Campo de trigo de Villalpando';
  scene.add(root);
  const uniforms = {
    uLean: { value: 0 }, uRipple: { value: 0 }, uIdle: { value: 0 }, uTime: { value: 0 }, uBreeze: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.71, 0.71) },
    uHand: { value: Array.from({ length: HAND_POINTS }, () => new THREE.Vector4(0, 0, 0, 1)) },
    uGust: { value: Array.from({ length: GUSTS }, () => new THREE.Vector4(0, 0, -100, 0)) },
    uGustDir: { value: Array.from({ length: GUSTS }, () => new THREE.Vector4(1, 0, 0, 0)) },
    uClock: { value: 0 }, uRipe: { value: 1 }, uCut: { value: 0 },
  };
  root.userData.wind = uniforms; // read-only view for tests and diagnostics
  skyAndGround(THREE, root);
  const roadPaint = road(THREE, root);
  const paintNight = new THREE.Color('#6f6c66');
  const { field, farField, horizonField, earMaterial } = plantField(THREE, uniforms, options.seed ?? 1979);
  root.add(field, farField, horizonField);
  const { plate, pickables } = townSign(THREE, root);
  trafficSigns(THREE, root);
  const exit = exitSign(THREE, root);
  pickables.push(...exit.pickables);
  verge(THREE, root, (options.seed ?? 1979) + 7);
  const infoBoxes = infoTargets(THREE, root);
  const traffic = passingTraffic(THREE, root, (options.seed ?? 1979) + 11);
  let rattle = 0;
  // Villalpando ahead, Villamayor de Campos behind at the other end of the road, and
  // another village across the road, so far away it is almost lost in the haze.
  const towns = TOWNS.map((town) => farTown(THREE, root, (options.seed ?? 1979) + town.seed, town));
  tierraDeCampos(THREE, root, options.seed ?? 1979, uniforms);
  const cloudLayer = clouds(THREE, root, options.seed ?? 1979);

  const hemi = new THREE.HemisphereLight('#e4ecf7', '#9a7444', 1.5);
  root.add(hemi);
  // Late-afternoon sun behind the town: it lights the ears of wheat from behind.
  const sun = new THREE.DirectionalLight('#ffd9a0', 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -4;
  sun.shadow.camera.right = sun.shadow.camera.top = 4;
  sun.shadow.normalBias = 0.02;
  sun.target.position.set(SIGN_POSITION[0], GROUND, SIGN_POSITION[2]);
  root.add(sun, sun.target);

  // Warm haze instead of the host's dark fog: the land fades with distance into the
  // colour of the horizon. The towns and the sky already carry their own haze.
  const hostFog = scene.fog;
  scene.fog = new THREE.Fog(HORIZON, 38, 135);
  const hazed = new Set(['Cielo', 'Nubes', 'Pueblo de Villalpando', 'Villamayor de Campos', 'Pueblo lejano', 'Cartel de Villalpando', 'Cartel de salida de Villalpando']);
  root.children.forEach((child) => {
    if (hazed.has(child.name) || child.isPoints) return;
    child.traverse((object) => {
      (Array.isArray(object.material) ? object.material : [object.material]).forEach((material) => { if (material && !material.isShaderMaterial && !material.userData.noTint) material.fog = true; });
    });
  });

  // The sky of the day and the night (cielo.js) and the pigeons of the dovecotes.
  const sky = createSky(THREE, root, { scene, sun, hemi, clouds: cloudLayer, towns: TOWNS, roadX: ROAD_X, townZ: TOWN_Z, seed: options.seed ?? 1979 });
  const pigeons = createPigeons(THREE, root, DOVECOTES.map(([x, z]) => [x, z]), GROUND);
  // The hand: the last few points where the pointer brushed the wheat.
  const touches = Array.from({ length: HAND_POINTS }, () => ({ x: 0, z: 0, pressure: 0, clock: -100 }));
  let nextTouch = 0;
  let nextGust = 0;
  let clock = 0;
  sky.update({ hour: options.hour ?? 20.5, time: 0 });

  let disposed = false;
  return {
    ground: GROUND,
    sky: sky.state,
    pigeons,
    /** How many vehicles are on the road right now. */
    get traffic() { return traffic.moving; },
    /** Where the pointer brushes the field (metres) and how hard (0..1, from Rust hand_pressure). */
    touch({ x, z, pressure }) {
      if (disposed || !Number.isFinite(x) || !Number.isFinite(z)) return;
      const last = touches[(nextTouch + HAND_POINTS - 1) % HAND_POINTS];
      // A point every 25 cm is enough for a smooth trail; closer, just refresh it.
      if (Math.hypot(last.x - x, last.z - z) < 0.25 && clock - last.clock < 0.3) {
        Object.assign(last, { x, z, pressure: Math.max(last.pressure * 0.8, pressure), clock });
        return;
      }
      Object.assign(touches[nextTouch], { x, z, pressure: Math.max(0, Math.min(1, pressure)), clock });
      nextTouch = (nextTouch + 1) % HAND_POINTS;
    },
    /**
     * A gust across the field. With `direction` ([dx, dz], where it blows to) it is a
     * straight front from beyond the field; without it, a ring from the point [x, z].
     */
    gust({ strength, direction = null, at = [0, 0] }) {
      if (disposed || !(strength > 0)) return;
      const slot = nextGust;
      nextGust = (nextGust + 1) % GUSTS;
      if (direction) {
        const length = Math.hypot(direction[0], direction[1]) || 1;
        const [dx, dz] = [direction[0] / length, direction[1] / length];
        // Born 12 m upwind: the front reaches the sign in under two seconds and then
        // crosses the rest of the field, fading as it goes.
        uniforms.uGust.value[slot].set(-dx * 12, -dz * 12, clock, Math.min(1, strength));
        uniforms.uGustDir.value[slot].set(dx, dz, 0, 0);
      } else {
        uniforms.uGust.value[slot].set(at[0], at[1], clock, Math.min(1, strength));
        uniforms.uGustDir.value[slot].set(0, 0, 1, 0);
      }
    },
    releasePigeons() { return !disposed && sky.state.night < 0.5 && pigeons.launch(clock); },
    pickables,
    // Invisible boxes over the traffic signs, towers and dovecotes; each carries
    // { title, text, focus, distance } for the host's info card and camera flight.
    infoTargets: infoBoxes,
    // The signs never move: the host camera flies from the entry sign (signFocus)
    // to the end-of-town sign across the road (exitFocus) and back.
    signFocus: new THREE.Vector3(SIGN_POSITION[0], GROUND + 1.42, SIGN_POSITION[2]),
    exitFocus: new THREE.Vector3(EXIT_SIGN_POSITION[0], GROUND + 1.42, EXIT_SIGN_POSITION[2]),
    update({ values, time, motionTime = time, delta, reducedMotion, hour = 20.5, windDir = [0.71, 0.71] }) {
      if (disposed) return;
      const still = reducedMotion || options.reducedMotion;
      clock = motionTime;
      uniforms.uClock.value = motionTime;
      uniforms.uWindDir.value.set(windDir[0], windDir[1]).normalize();
      uniforms.uRipe.value = Math.max(0, Math.min(1, values.ripe ?? 1));
      uniforms.uCut.value = values.cut ? 1 : 0;
      // Fresh touches push hardest and fade in about half a second.
      touches.forEach((t, i) => uniforms.uHand.value[i].set(t.x, t.z, still ? 0 : t.pressure * 0.75 * Math.exp(-(clock - t.clock) * 2.2), 1.1));
      if (still) uniforms.uGust.value.forEach((g) => { g.w = 0; });
      const light = sky.update({ hour, time: motionTime, high: still ? 0 : features.high ?? 0, bass: still ? 0 : features.bass ?? 0 });
      pigeons.update(motionTime, still);
      // Media time drives the waves; motionTime keeps a faint breeze while paused.
      uniforms.uTime.value = time;
      uniforms.uLean.value = still ? 0 : values.lean;
      uniforms.uRipple.value = still ? 0 : values.ripple;
      uniforms.uBreeze.value = motionTime;
      uniforms.uIdle.value = still ? 0 : 0.11;
      // Light still explains the music when motion is reduced.
      // At night the sun no longer lights the ears: the highs go to the stars instead.
      earMaterial.emissiveIntensity = values.glow * 0.45 * light.daylight;
      // Designed: the mids rattle the sign plate on its clamps. Rust gives the
      // amplitude (assembly_twist, 0..0.55 rad, made for a sculpture); a sheet of
      // metal on two clamps only takes about a tenth of it (≤ 3°). The shake
      // follows the track time and fades out smoothly when the mids drop.
      const target = still ? 0 : (values.assemblyTwist ?? 0) * 0.1;
      rattle += (target - rattle) * Math.min(1, (delta ?? 1 / 60) * 6);
      plate.rotation.x = rattle * (0.65 * Math.sin(time * 13.1) + 0.35 * Math.sin(time * 7.3 + 1.2));
      plate.rotation.z = rattle * 0.25 * Math.sin(time * 9.7 + 0.4);
      sun.intensity = light.sunBase * (0.85 + values.glow * 0.2);
      // A trickle of traffic all the time, and a strong beat sends one more car (none with reduced motion).
      traffic.update(values.beat ?? 0, delta ?? 1 / 60, still, light.daylight, hour);
      roadPaint.color.copy(roadPaint.userData.base).multiply(light.tint);
      if (roadPaint.color.r < paintNight.r) roadPaint.color.lerp(paintNight, light.night);
      for (const town of towns) town.update({ night: light.night, tint: light.tint, time: motionTime ?? time ?? 0, still });
      root.userData.features = { bass: features.bass, rms: features.rms, high: features.high };
    },
    resize({ width, height, pixelRatio }) {
      root.userData.viewport = { width, height, pixelRatio };
      sky.resize(pixelRatio);
      traffic.resize(pixelRatio);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      scene.fog = hostFog;
      const geometries = new Set();
      const materials = new Set();
      root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((m) => materials.add(m));
        object.shadow?.map?.dispose();
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => { material.map?.dispose(); material.dispose(); });
      root.clear();
    },
  };
}
