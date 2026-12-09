import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// El cielo de Tierra de Campos a lo largo de un día de julio, con la siega cerca.
// The sun follows its real path over Villalpando (latitude 41.87° N) in early July:
// it rises in the east behind the camera, crosses the south and sets behind the town.
// The sky is a physical model of the atmosphere (Preetham, three.js Sky); at night a
// full moon rises opposite the sun, the stars turn round the pole and the towns
// light up. Nothing here listens to the audio except two small, declared touches:
// the highs make the stars twinkle and the bass makes the town lights breathe.
import { Sky } from 'three/addons/objects/Sky.js';

const DEG = Math.PI / 180;
export const LATITUDE = 41.87; // Villalpando, Zamora
export const DECLINATION = 21.5; // the sun in early July, harvest time
// Solar noon in Villalpando in July, in Spanish summer time: 12:00 UTC, plus
// 4 minutes per degree west of Greenwich (5.41° W), plus the equation of time (+4 min).
export const SOLAR_NOON = 14 + 26 / 60;

const wrapHour = (hour) => (Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 20.5);

/**
 * Where the sun is at a local clock hour (0..24). Pure: same hour, same sun.
 * Scene axes: +x north, +y up, +z east (so -z is west, towards Villalpando).
 * @returns {{ elevation: number, azimuth: number, direction: number[] }} degrees and a unit vector
 */
export function sunAt(hour) {
  const h = (wrapHour(hour) - SOLAR_NOON) * 15 * DEG; // hour angle
  const lat = LATITUDE * DEG;
  const dec = DECLINATION * DEG;
  const sinEl = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h);
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  // Azimuth from north, clockwise (east = 90°).
  const az = Math.atan2(-Math.cos(dec) * Math.sin(h), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(h));
  return {
    elevation: el / DEG,
    azimuth: ((az / DEG) + 360) % 360,
    direction: [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)],
  };
}

/** "21:34" for an hour like 21.57. */
export function clockText(hour) {
  const minutes = Math.floor(wrapHour(hour) * 60 + 1e-6) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

// How the light of the place changes with the height of the sun (degrees).
// Colours chosen by eye against photographs of Tierra de Campos at each time of day.
const KEYS = [
  // elevation, fog/horizon, hemisphere sky, hemisphere ground, hemisphere intensity,
  // sun colour, sun intensity, cloud colour, cloud opacity, far-town tint, sky gain
  [-90, '#03050b', '#1d2a45', '#07080c', 0.32, '#000000', 0, '#10141f', 0.3, '#0b0f1a', 0.1],
  [-14, '#04070f', '#22304f', '#090a0f', 0.34, '#000000', 0, '#121826', 0.3, '#0e1320', 0.1],
  [-7, '#171b2d', '#3b4770', '#14131a', 0.48, '#000000', 0, '#3a3650', 0.5, '#262838', 0.35],
  [-2.5, '#5f4a5c', '#7a82a8', '#2e241f', 0.75, '#ff7a3c', 0.15, '#b9786e', 0.7, '#6e5a5e', 0.8],
  [2, '#dc9563', '#b9bdd2', '#6e4f33', 1.05, '#ff9d55', 1.3, '#f2a27c', 0.8, '#d9a57c', 0.9],
  [8, '#e9c597', '#d6dde9', '#916b40', 1.35, '#ffc888', 2.0, '#ffe2c4', 0.8, '#f2d2a8', 0.62],
  [20, '#cdd6dc', '#e2eaf6', '#9a7444', 1.5, '#ffe9c8', 2.5, '#fffaf2', 0.85, '#fff6e8', 0.42],
  [90, '#c3d2de', '#e6eef9', '#9a7444', 1.55, '#fff6e6', 2.8, '#ffffff', 0.85, '#ffffff', 0.38],
];

function lightAt(THREE, elevation) {
  let i = 1;
  while (i < KEYS.length - 1 && KEYS[i][0] < elevation) i++;
  const a = KEYS[i - 1];
  const b = KEYS[i];
  const t = Math.min(1, Math.max(0, (elevation - a[0]) / (b[0] - a[0])));
  const colour = (k) => new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t);
  const number = (k) => a[k] + (b[k] - a[k]) * t;
  return {
    fog: colour(1), hemiSky: colour(2), hemiGround: colour(3), hemi: number(4),
    sunColour: colour(5), sun: number(6), cloud: colour(7), cloudOpacity: number(8),
    tint: colour(9), skyGain: number(10),
  };
}

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Deterministic pseudo-random numbers, so every visit sees the same sky.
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

function physicalSky(THREE) {
  const sky = new Sky();
  sky.name = 'Cielo';
  sky.scale.setScalar(200); // a box of ±100 m: well inside the camera's far plane
  const u = sky.material.uniforms;
  u.turbidity.value = 2.4; // clear, dry summer air over a cereal plain, a little dusty
  u.rayleigh.value = 1.9;
  u.mieCoefficient.value = 0.006;
  u.mieDirectionalG.value = 0.82;
  Object.assign(u, {
    uSkyGain: { value: 1 },
    uNight: { value: 0 },
    uTwilight: { value: 0 },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uSunFlat: { value: new THREE.Vector2(0, -1) },
    uTownGlow: { value: 0.6 },
  });
  // Add the night to the physical model: moonlit blue, the halo of the moon, the blue
  // hour after sunset and the faint orange glow of Villalpando's streetlights to the west.
  sky.material.fragmentShader = sky.material.fragmentShader
    .replace('uniform vec3 up;', `uniform vec3 up;
uniform float uSkyGain;
uniform float uNight;
uniform float uTwilight;
uniform vec3 uMoonDir;
uniform vec2 uSunFlat;
uniform float uTownGlow;`)
    .replace('gl_FragColor = vec4( retColor, 1.0 );', `retColor *= uSkyGain;
float above = clamp(direction.y, 0.0, 1.0);
float moonAngle = max(0.0, dot(direction, uMoonDir));
retColor += uNight * (mix(vec3(0.010, 0.016, 0.034), vec3(0.002, 0.004, 0.013), pow(above, 0.4))
  + vec3(0.10, 0.12, 0.16) * pow(moonAngle, 80.0) + vec3(0.03, 0.04, 0.06) * pow(moonAngle, 8.0));
vec2 across = length(direction.xz) > 0.0001 ? normalize(direction.xz) : vec2(0.0);
float towardSun = 0.5 + 0.5 * dot(across, uSunFlat);
float low = 1.0 - smoothstep(0.0, 0.35, above);
retColor += uTwilight * (mix(vec3(0.03, 0.06, 0.17), vec3(0.38, 0.17, 0.05), towardSun * towardSun * low * low) * (0.4 + 0.6 * low));
float west = pow(max(0.0, -across.y), 6.0);
retColor += uNight * uTownGlow * west * (1.0 - smoothstep(0.0, 0.035, above)) * vec3(0.035, 0.018, 0.005);
gl_FragColor = vec4( retColor, 1.0 );`);
  return sky;
}

// Stars on a sphere that turns round the celestial pole. Bright stars are few and
// slightly coloured; a dense band of faint ones is the Milky Way.
function starField(THREE, seed) {
  const next = random(seed);
  const positions = [];
  const sizes = [];
  const phases = [];
  const colours = [];
  const tints = ['#ffffff', '#cfdcff', '#fff1d8', '#ffd9b0', '#dfe8ff'].map((c) => new THREE.Color(c));
  const point = new THREE.Vector3();
  const add = (bright) => {
    const c = tints[Math.floor(next() * tints.length)];
    positions.push(point.x * 100, point.y * 100, point.z * 100);
    const magnitude = Math.pow(next(), bright ? 2.2 : 5);
    sizes.push(bright ? 1.2 + magnitude * 3.2 : 0.8 + magnitude * 1.2);
    phases.push(next());
    const dim = bright ? 0.55 + magnitude * 0.45 : 0.22 + magnitude * 0.3;
    colours.push(c.r * dim, c.g * dim, c.b * dim);
  };
  for (let i = 0; i < 2400; i++) {
    point.set(next() * 2 - 1, next() * 2 - 1, next() * 2 - 1);
    if (point.lengthSq() > 1 || point.lengthSq() < 0.01) { i--; continue; }
    point.normalize();
    add(true);
  }
  // The Milky Way: a great circle tilted against the celestial equator, with scatter.
  const axis = new THREE.Vector3(0.35, 0.55, 0.76).normalize();
  const u = new THREE.Vector3(1, 0, 0).cross(axis).normalize();
  const v = axis.clone().cross(u);
  for (let i = 0; i < 4200; i++) {
    const angle = next() * Math.PI * 2;
    const spread = (next() + next() + next() - 1.5) * 0.16;
    point.copy(u).multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle)).addScaledVector(axis, spread).normalize();
    add(false);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colours, 3));
  const material = new THREE.ShaderMaterial({
    name: 'Estrellas',
    uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uTwinkle: { value: 0 }, uPixelRatio: { value: 1 } },
    vertexShader: `attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;
uniform float uOpacity;
uniform float uTime;
uniform float uTwinkle;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 dir = normalize(world.xyz);
  // Stars fade into the haze near the horizon, as the air there is thicker.
  float horizon = smoothstep(-0.01, 0.2, dir.y);
  float twinkle = 1.0 + (0.12 + 0.55 * uTwinkle) * sin(uTime * (1.7 + aPhase * 3.4) + aPhase * 40.0);
  vAlpha = uOpacity * horizon * twinkle;
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_PointSize = aSize * uPixelRatio;
}`,
    fragmentShader: `varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vColor * 1.6, a * vAlpha);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const stars = new THREE.Points(geometry, material);
  stars.name = 'Estrellas';
  stars.frustumCulled = false;
  return stars;
}

// A full moon drawn once in a canvas: an original pattern of dark seas, not a photo.
function moonSprite(THREE, seed) {
  const material = new THREE.SpriteMaterial({ color: '#f3f1ea', transparent: true, depthWrite: false, fog: false, opacity: 0 });
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const glow = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
    glow.addColorStop(0, 'rgba(255,255,245,1)');
    glow.addColorStop(0.42, 'rgba(255,255,245,1)');
    glow.addColorStop(0.47, 'rgba(255,255,245,0.12)');
    glow.addColorStop(1, 'rgba(255,255,245,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);
    ctx.save();
    ctx.beginPath();
    ctx.arc(64, 64, 28, 0, Math.PI * 2);
    ctx.clip();
    const next = random(seed);
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = `rgba(120, 124, 132, ${0.18 + next() * 0.2})`;
      ctx.beginPath();
      ctx.ellipse(40 + next() * 40, 42 + next() * 36, 5 + next() * 10, 4 + next() * 8, next() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    material.map = map;
  }
  const moon = new THREE.Sprite(material);
  moon.name = 'Luna';
  moon.scale.setScalar(5.2); // the disc is 28 of 64 px: about 1.3° across, a little bigger than life
  return moon;
}

// Warm windows and streetlights in the towns, and a row of lamps at the entrance of
// Villalpando. Seen from the field they are points of light on the dark horizon.
function townLights(THREE, towns, seed) {
  const next = random(seed);
  const positions = [];
  const colours = [];
  const sizes = [];
  const warm = new THREE.Color('#ffc574');
  const sodium = new THREE.Color('#ffa94a');
  const led = new THREE.Color('#fff1d6');
  for (const town of towns) {
    const big = town.villalpando !== false;
    const halfWidth = (big ? 17 : 8) * town.scale;
    const halfDepth = (big ? 7 : 3.5) * town.scale;
    const count = big ? 70 : 22; // street lamps; the windows are drawn on the houses
    for (let i = 0; i < count; i++) {
      const x = (next() * 2 - 1) * halfWidth;
      const z = (next() * 2 - 1) * halfDepth;
      const turn = town.turn ?? 0;
      // Street lamps hang on the walls, below the eaves: never above the roofs.
      positions.push(town.x + x * Math.cos(turn) + z * Math.sin(town.turn ?? 0), -1.2 + (0.3 + next() * 0.25) * town.scale, town.z - x * Math.sin(turn) + z * Math.cos(turn));
      const c = next() < 0.65 ? sodium : next() < 0.5 ? warm : led;
      colours.push(c.r, c.g, c.b);
      sizes.push(1.2 + next() * 1.6);
    }
  }
  return { positions, colours, sizes };
}

/**
 * The sky, the lights of the day and the night, and the lit towns.
 * @param {object} THREE three.js namespace from the host
 * @param {object} root group the scene belongs to
 * @param {object} parts { scene, sun, hemi, clouds, towns, roadX, townZ, seed }
 */
export function createSky(THREE, root, { scene, sun, hemi, clouds, towns, roadX, townZ, seed = 1979 }) {
  const sky = physicalSky(THREE);
  const stars = starField(THREE, seed + 31);
  const moon = moonSprite(THREE, seed + 37);
  const moonLight = new THREE.DirectionalLight('#9fb3dc', 0);
  moonLight.name = 'Luz de la luna';
  root.add(sky, stars, moon, moonLight, moonLight.target);

  const lit = townLights(THREE, towns, seed + 41);
  // Streetlights on both sides of the road where it enters Villalpando, drawn like the
  // ones on any Castilian road: a concrete footing, a tapered grey post, an arm that
  // curves out over the road and a flat lamp head with its glass underneath, lit at night.
  const LAMP_TOP = 1.9; // top of the straight post (the ground is at -1.2)
  const BEND = 0.45, REACH = 0.95; // radius of the curve and length of the arm over the road
  const postParts = [], lensParts = [], heads = [];
  for (let z = townZ + 4; z < townZ + 22; z += 3.2) {
    for (const side of [-1, 1]) {
      const px = roadX + side * 4.4, toRoad = -side;
      const headX = px + toRoad * (BEND + REACH), headY = LAMP_TOP + BEND;
      heads.push(headX, z);
      postParts.push(new THREE.CylinderGeometry(0.16, 0.19, 0.3, 8).translate(px, -1.05, z)); // footing
      postParts.push(new THREE.CylinderGeometry(0.05, 0.085, LAMP_TOP + 1.2, 8).translate(px, (LAMP_TOP - 1.2) / 2, z));
      const curve = new THREE.TorusGeometry(BEND, 0.04, 6, 10, Math.PI / 2);
      if (side < 0) curve.rotateY(Math.PI); // mirror it towards the road
      postParts.push(curve.translate(px + toRoad * BEND, LAMP_TOP, z));
      postParts.push(new THREE.CylinderGeometry(0.04, 0.04, REACH, 6).rotateZ(Math.PI / 2).translate(px + toRoad * (BEND + REACH / 2), headY, z));
      // The lamp head: a flat, slightly tapered body tilted a touch up from the road.
      postParts.push(new THREE.BoxGeometry(0.62, 0.11, 0.3).translate(headX + toRoad * 0.12, headY + 0.01, z));
      postParts.push(new THREE.BoxGeometry(0.4, 0.06, 0.24).translate(headX + toRoad * 0.08, headY + 0.08, z));
      lensParts.push(new THREE.BoxGeometry(0.5, 0.025, 0.22).translate(headX + toRoad * 0.12, headY - 0.055, z));
      lit.positions.push(headX + toRoad * 0.12, headY - 0.09, z);
      lit.colours.push(1, 0.66, 0.3);
      lit.sizes.push(2.2);
    }
  }
  // Under each entrance lamp, a warm pool of light on the road and the verge.
  const poolTexture = typeof document === 'undefined' ? null : (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    const radial = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    radial.addColorStop(0, 'rgb(255 255 255 / 0.9)'); radial.addColorStop(0.45, 'rgb(255 255 255 / 0.35)'); radial.addColorStop(1, 'rgb(255 255 255 / 0)');
    g.fillStyle = radial; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  })();
  const poolParts = [];
  for (let k = 0; k < heads.length; k += 2) poolParts.push(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2).translate(heads[k], -1.17, heads[k + 1]));
  const poolMaterial = new THREE.MeshBasicMaterial({ map: poolTexture, color: '#ff9d45', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  poolMaterial.userData.noTint = true;
  const pools = new THREE.Mesh(mergeGeometries(poolParts), poolMaterial);
  poolParts.forEach((g) => g.dispose());
  pools.name = 'Luz de las farolas';
  pools.visible = false;
  root.add(pools);
  const posts = new THREE.Mesh(mergeGeometries(postParts), new THREE.MeshStandardMaterial({ color: '#4b4f54', roughness: 0.7, metalness: 0.4 }));
  postParts.forEach((g) => g.dispose());
  posts.name = 'Farolas';
  posts.castShadow = true;
  // The glass of each lamp: grey by day, glowing sodium orange at night.
  const lensMaterial = new THREE.MeshBasicMaterial({ color: '#6d6a63', fog: false });
  lensMaterial.userData.noTint = true;
  const lenses = new THREE.Mesh(mergeGeometries(lensParts), lensMaterial);
  lensParts.forEach((g) => g.dispose());
  lenses.name = 'Farolas · cristal';
  const lensDay = new THREE.Color('#6d6a63'), lensNight = new THREE.Color('#ffc277');
  root.add(posts, lenses);
  const lightsGeometry = new THREE.BufferGeometry();
  lightsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lit.positions, 3));
  lightsGeometry.setAttribute('aColor', new THREE.Float32BufferAttribute(lit.colours, 3));
  lightsGeometry.setAttribute('aSize', new THREE.Float32BufferAttribute(lit.sizes, 1));
  const lightsMaterial = new THREE.ShaderMaterial({
    name: 'Luces del pueblo',
    uniforms: { uOn: { value: 0 }, uBreath: { value: 0 }, uPixelRatio: { value: 1 } },
    vertexShader: `attribute vec3 aColor;
attribute float aSize;
uniform float uOn;
uniform float uBreath;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // Far lights stay small but never vanish: a lamp is a point, whatever the distance.
  gl_PointSize = clamp(aSize * 150.0 / -mv.z, 2.5, 16.0) * uPixelRatio * (1.0 + 0.35 * uBreath);
  vColor = aColor;
  vAlpha = uOn;
}`,
    fragmentShader: `varying vec3 vColor;
varying float vAlpha;
void main() {
  // A small hot core and a soft halo, as a lamp looks through the warm night air.
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = smoothstep(0.28, 0.0, d);
  float halo = exp(-d * d * 5.0) * 0.4;
  gl_FragColor = vec4(vColor * (core * 1.5 + halo), (core + halo) * vAlpha);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const lights = new THREE.Points(lightsGeometry, lightsMaterial);
  lights.name = 'Luces del pueblo';
  lights.frustumCulled = false;
  root.add(lights);

  // Flat-coloured far towns carry their haze in their colour, so they do not respond
  // to light: tint them by hand with the light of the hour.
  const flat = [];
  root.traverse((object) => {
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material?.isMeshBasicMaterial && object !== sky && !material.userData.noTint) flat.push([material, material.color.clone()]);
    }
  });
  // Road signs glow a little by day (retroreflective sheeting catching the sun);
  // at night, with no headlights on them, they go almost dark.
  const glowing = [];
  root.traverse((object) => {
    const material = object.material;
    if (material?.emissiveMap && !Array.isArray(material)) glowing.push([material, material.emissiveIntensity]);
  });
  const cloudSprites = [];
  clouds?.traverse((object) => { if (object.isSprite) cloudSprites.push(object.material); });

  const poleAxis = new THREE.Vector3(Math.cos(LATITUDE * DEG), Math.sin(LATITUDE * DEG), 0);
  const sunVector = new THREE.Vector3();
  const moonVector = new THREE.Vector3();
  let lastHour = NaN;
  const state = { elevation: 0, night: 0, daylight: 1, sunBase: 0, tint: new THREE.Color(1, 1, 1) };

  return {
    state,
    update({ hour, time, high = 0, bass = 0 }) {
      const sunNow = sunAt(hour);
      stars.material.uniforms.uTime.value = time;
      stars.material.uniforms.uTwinkle.value = high;
      lightsMaterial.uniforms.uBreath.value = bass;
      // The light changes slowly: no need to recompute colours for a tiny step.
      if (Math.abs(hour - lastHour) < 0.002) return state;
      lastHour = hour;
      const e = sunNow.elevation;
      const night = 1 - smoothstep(-12, -3, e);
      const twilight = smoothstep(-14, -5, e) * (1 - smoothstep(-1, 4, e));
      Object.assign(state, { elevation: e, night, daylight: smoothstep(-3, 6, e), azimuth: sunNow.azimuth });
      sunVector.fromArray(sunNow.direction);
      moonVector.copy(sunVector).negate(); // full moon: opposite the sun
      const u = sky.material.uniforms;
      u.sunPosition.value.copy(sunVector);
      u.uMoonDir.value.copy(moonVector);
      u.uNight.value = night;
      u.uTwilight.value = twilight;
      u.uSunFlat.value.set(sunVector.x, sunVector.z).normalize();
      const light = lightAt(THREE, e);
      u.uSkyGain.value = light.skyGain;
      scene.fog.color.copy(light.fog);
      if (scene.background?.isColor) scene.background.copy(light.fog);
      hemi.color.copy(light.hemiSky);
      hemi.groundColor.copy(light.hemiGround);
      hemi.intensity = light.hemi;
      sun.color.copy(light.sunColour);
      sun.intensity = light.sun * smoothstep(-2.5, 1.5, e);
      state.sunBase = sun.intensity;
      sun.position.copy(sun.target.position).addScaledVector(sunVector, 20);
      sun.castShadow = e > -1;
      const moonUp = smoothstep(-2, 6, Math.asin(moonVector.y) / DEG);
      moonLight.intensity = 0.55 * night * moonUp;
      moonLight.position.copy(sun.target.position).addScaledVector(moonVector, 20);
      moonLight.target.position.copy(sun.target.position);
      moon.position.copy(moonVector).multiplyScalar(96);
      moon.material.opacity = Math.max(0.15 * (1 - night), night) * moonUp;
      moon.visible = moon.material.opacity > 0.01;
      stars.material.uniforms.uOpacity.value = night;
      stars.visible = night > 0.01;
      // The sky turns once a day round the pole, rising in the east.
      stars.quaternion.setFromAxisAngle(poleAxis, -(hour / 24) * Math.PI * 2);
      lightsMaterial.uniforms.uOn.value = smoothstep(-4, -10, e) * 0.9 + smoothstep(2, -4, e) * 0.1;
      lights.visible = lightsMaterial.uniforms.uOn.value > 0.01;
      state.tint.copy(light.tint);
      for (const [material, base] of flat) material.color.copy(base).multiply(light.tint);
      poolMaterial.opacity = lightsMaterial.uniforms.uOn.value * 0.55;
      pools.visible = poolMaterial.opacity > 0.01;
      lensMaterial.color.copy(lensDay).multiply(light.tint).lerp(lensNight, lightsMaterial.uniforms.uOn.value);
      for (const [material, base] of glowing) material.emissiveIntensity = base * (0.04 + 0.96 * smoothstep(-6, 4, e));
      for (const material of cloudSprites) { material.color.copy(light.cloud); material.opacity = light.cloudOpacity; }
      return state;
    },
    resize(pixelRatio) {
      stars.material.uniforms.uPixelRatio.value = pixelRatio;
      lightsMaterial.uniforms.uPixelRatio.value = pixelRatio;
    },
  };
}
