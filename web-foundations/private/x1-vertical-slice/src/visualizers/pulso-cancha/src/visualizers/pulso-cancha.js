import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DEFAULT_VALUES = {
  ballHeight: 0,
  floorImpact: 0,
  playerCrouch: 0,
  armDrive: 0,
  crossover: 0,
  crowdCheer: 0,
  rimGlow: 0,
  courtGlow: 0,
  onsetPulse: 0,
};

const DRIBBLE_SPOT_X = 0.0;
const DRIBBLE_SPOT_Z = 0.50;
const SHOCKWAVE_MAX_RADIUS = 5.6;
const BALL_RADIUS = 0.122;

const COURT_MIN_X = -5.2;
const COURT_MAX_X = 5.2;
const COURT_MIN_Z = -5.0;
const COURT_MAX_Z = 4.2;

const UPPER_ARM_LEN = 0.29;
const FOREARM_PALM_LEN = 0.28;

const REQUIRED_NODE_NAMES = [
  'Court_Floor',
  'Court_Lines',
  'Arena_Bleachers',
  'Crowd_Root',
  'Crowd_Row_0',
  'Crowd_Arms_0',
  'Hoop_Structure',
  'Hoop_RimNet',
  'Basketball_Ball',
  'Basketball_Seams',
  'Player_Root',
  'Player_Shoes',
  'Player_Shins',
  'Player_Thighs',
  'Player_Torso',
  'Player_Trim',
  'Player_Head',
  'Player_Headband',
  'Player_UpperArm_R',
  'Player_Forearm_R',
  'Player_UpperArm_L',
  'Player_Forearm_L',
];

function clamp(value, min, max) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hash2d(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

// Pure in-memory RGBA DataTexture for realistic two-tone stained maple parquet, painted key & apron.
function createHardwoodCourtTextures(THREE) {
  const width = 512;
  const height = 512;
  const colorData = new Uint8Array(width * height * 4);
  const roughData = new Uint8Array(width * height * 4);

  const spanX = COURT_MAX_X - COURT_MIN_X;
  const spanZ = COURT_MAX_Z - COURT_MIN_Z;

  for (let py = 0; py < height; py++) {
    // Note: glTF UV v=0 corresponds to COURT_MIN_Z (-5.0) and v=1 to COURT_MAX_Z (+4.2)
    const v = py / (height - 1);
    const wz = COURT_MIN_Z + v * spanZ;

    for (let px = 0; px < width; px++) {
      const u = px / (width - 1);
      const wx = COURT_MIN_X + u * spanX;
      const idx = (py * width + px) * 4;

      const inBounds = wx >= -4.40 && wx <= 4.40 && wz >= -4.20 && wz <= 3.70;
      const inKey = wx >= -1.45 && wx <= 1.45 && wz >= -4.20 && wz <= -0.45;
      const distHoop = Math.hypot(wx, wz - -3.22);
      const insideThree = Math.abs(wx) < 3.85 && distHoop < 4.45;

      // Individual maple plank coordinates (9cm wide boards running along Z, staggered joints)
      const plankCol = Math.floor((wx + 10.0) / 0.095);
      const stagger = (plankCol % 2) * 0.42 + hash2d(plankCol, 3) * 0.35;
      const plankRow = Math.floor((wz + 10.0 + stagger) / 0.88);
      const boardTone = hash2d(plankCol, plankRow);

      const localX = ((wx + 10.0) / 0.095) % 1;
      const localZ = ((wz + 10.0 + stagger) / 0.88) % 1;
      const seamFactor =
        localX < 0.045 || localX > 0.955 || localZ < 0.014 || localZ > 0.986 ? 0.82 : 1.0;

      // Subtle wood grain waves along Z
      const grain =
        Math.sin(wz * 18.0 + boardTone * 6.28 + Math.sin(wx * 95.0) * 0.6) * 0.035 +
        (boardTone - 0.5) * 0.085;

      let r;
      let g;
      let b;
      let rough;

      if (!inBounds) {
        // Dark midnight-navy arena out-of-bounds apron
        r = 18 + grain * 18;
        g = 27 + grain * 22;
        b = 46 + grain * 28;
        rough = 135;
      } else if (inKey) {
        // Painted arena key ("La Pintura") in deep royal blue with subtlecrimson inner trim & wood sheen
        const keyInnerBorder =
          Math.abs(Math.abs(wx) - 1.36) < 0.035 || Math.abs(wz - -0.54) < 0.035;
        if (keyInnerBorder) {
          r = 168;
          g = 36;
          b = 34;
        } else {
          r = (22 + grain * 26) * seamFactor;
          g = (46 + grain * 32) * seamFactor;
          b = (88 + grain * 42) * seamFactor;
        }
        rough = 86 + boardTone * 22;
      } else {
        // Stained varnished maple hardwood: lighter honey maple inside 3pt arc, warm golden outside
        const baseR = insideThree ? 196 : 168;
        const baseG = insideThree ? 136 : 110;
        const baseB = insideThree ? 76 : 58;
        r = (baseR + grain * 180) * seamFactor;
        g = (baseG + grain * 135) * seamFactor;
        b = (baseB + grain * 85) * seamFactor;
        rough = 74 + boardTone * 34 + (seamFactor < 1 ? 45 : 0);
      }

      colorData[idx] = clamp(Math.round(r), 0, 255);
      colorData[idx + 1] = clamp(Math.round(g), 0, 255);
      colorData[idx + 2] = clamp(Math.round(b), 0, 255);
      colorData[idx + 3] = 255;

      const rv = clamp(Math.round(rough), 35, 235);
      roughData[idx] = rv;
      roughData[idx + 1] = rv;
      roughData[idx + 2] = rv;
      roughData[idx + 3] = 255;
    }
  }

  const colorMap = new THREE.DataTexture(colorData, width, height, THREE.RGBAFormat);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.ClampToEdgeWrapping;
  colorMap.wrapT = THREE.ClampToEdgeWrapping;
  colorMap.magFilter = THREE.LinearFilter;
  colorMap.minFilter = THREE.LinearMipmapLinearFilter;
  colorMap.generateMipmaps = true;
  colorMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, width, height, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  return { colorMap, roughnessMap };
}

// Fine pebbled leather bump texture for the basketball.
function createBasketballPebbleTexture(THREE) {
  const width = 256;
  const height = 128;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      // Cellular pebble pattern
      const gx = x * 0.55;
      const gy = y * 0.55;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let minDist = 1.5;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cx = ix + ox + 0.18 + hash2d(ix + ox, iy + oy) * 0.64;
          const cy = iy + oy + 0.18 + hash2d(iy + oy + 19, ix + ox + 7) * 0.64;
          minDist = Math.min(minDist, Math.hypot(gx - cx, gy - cy));
        }
      }
      const pebble = clamp01(1.0 - minDist * 1.45);
      const val = Math.round(90 + Math.sqrt(pebble) * 155);
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  const bumpMap = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.magFilter = THREE.LinearFilter;
  bumpMap.minFilter = THREE.LinearMipmapLinearFilter;
  bumpMap.generateMipmaps = true;
  bumpMap.needsUpdate = true;
  return bumpMap;
}

// Soft radial starburst DataTexture so smartphone/camera flashes in the bleachers read as crisp glowing flares.
function createFlashFlareTexture(THREE) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      const core = Math.exp(-r * r * 12.0);
      const halo = Math.exp(-r * r * 3.2) * 0.55;
      const cross =
        (Math.exp(-Math.abs(dy) * 14.0) * Math.exp(-Math.abs(dx) * 2.4) +
          Math.exp(-Math.abs(dx) * 14.0) * Math.exp(-Math.abs(dy) * 2.4)) *
        0.5;
      const alpha = clamp01((core + halo + cross) * (r <= 1.0 ? 1.0 - r * 0.15 : 0.0));
      data[idx] = 255;
      data[idx + 1] = Math.round(244 + 11 * core);
      data[idx + 2] = Math.round(205 + 50 * core);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// GPU fragment hook reconstructing court world XZ from planar UV and emitting a crisp bounce shockwave.
function attachCourtShockwaveShader(material, waveUniforms, tintVec3) {
  material.defines = { ...(material.defines || {}), USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uShockRadius = waveUniforms.uShockRadius;
    shader.uniforms.uShockIntensity = waveUniforms.uShockIntensity;
    shader.uniforms.uSpotGlow = waveUniforms.uSpotGlow;
    shader.uniforms.uBallXZ = waveUniforms.uBallXZ;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uShockRadius;
        uniform float uShockIntensity;
        uniform float uSpotGlow;
        uniform vec2 uBallXZ;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec2 courtXZ = vec2(
          ${COURT_MIN_X.toFixed(2)} + vUv.x * ${(COURT_MAX_X - COURT_MIN_X).toFixed(2)},
          ${COURT_MIN_Z.toFixed(2)} + vUv.y * ${(COURT_MAX_Z - COURT_MIN_Z).toFixed(2)}
        );
        float radialNorm = clamp(length(courtXZ - uBallXZ) / ${SHOCKWAVE_MAX_RADIUS.toFixed(2)}, 0.0, 1.0);
        float distRing = abs(radialNorm - uShockRadius);
        float shockRing = exp(-distRing * distRing * 220.0) * uShockIntensity;
        float dribblePool = exp(-radialNorm * radialNorm * 55.0) * uSpotGlow;
        totalEmissiveRadiance += ${tintVec3} * shockRing + vec3(1.0, 0.58, 0.22) * dribblePool;`
      );
  };
  material.needsUpdate = true;
}

// GPU vertex hook driving organic per-spectator stadium wave & individual hand cheering
// using the normalized phase encoded in `uv.x` and vertical arm/body reach in `uv.y` (1 draw call per mesh).
function attachCrowdIndividualShader(material, crowdUniforms, { isArms = false } = {}) {
  material.defines = { ...(material.defines || {}), USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCrowdTime = crowdUniforms.uCrowdTime;
    shader.uniforms.uCrowdCheer = crowdUniforms.uCrowdCheer;
    shader.uniforms.uCrowdImpact = crowdUniforms.uCrowdImpact;
    shader.uniforms.uCrowdMotion = crowdUniforms.uCrowdMotion;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCrowdTime;
        uniform float uCrowdCheer;
        uniform float uCrowdImpact;
        uniform float uCrowdMotion;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float fanPhase = uv.x * 6.28318530718;
        float fanTempo = 4.6 + fract(uv.x * 7.13) * 1.9;
        float fanBounce = max(0.0, sin(uCrowdTime * fanTempo + fanPhase));
        float fanSway = sin(uCrowdTime * (2.3 + fract(uv.x * 3.7) * 0.9) + fanPhase * 1.7);
        float fanAmp = (uCrowdCheer * 0.14 + uCrowdImpact * 0.08 + 0.012) * uCrowdMotion;
        float bodyWeight = clamp(uv.y, 0.0, 1.0);
        transformed.y += fanBounce * fanAmp * (0.28 + 0.72 * bodyWeight);
        transformed.x += fanSway * (0.022 + uCrowdCheer * 0.055) * bodyWeight * uCrowdMotion;
        ${
          isArms
            ? `float clapWave = sin(uCrowdTime * (fanTempo * 1.35) + fanPhase * 2.1);
        transformed.y += max(0.0, clapWave) * uCrowdCheer * 0.14 * bodyWeight * uCrowdMotion;
        transformed.x += clapWave * (0.03 + uCrowdCheer * 0.065) * bodyWeight * uCrowdMotion;
        transformed.z += fanBounce * uCrowdCheer * 0.06 * bodyWeight * uCrowdMotion;`
            : ''
        }`
      );
  };
  material.customProgramCacheKey = () => (isArms ? 'crowd-individual-arms' : 'crowd-individual-body');
  material.needsUpdate = true;
}

function encodeCrowdFanUVs(geometry, phaseU, reachV = 1.0) {
  const pos = geometry.attributes.position;
  if (!pos) return geometry;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = phaseU;
    uvs[i * 2 + 1] = reachV;
  }
  geometry.setAttribute('uv', new pos.constructor(uvs, 2));
  return geometry;
}

function encodePlanarCourtUVs(geometry) {
  const pos = geometry.attributes.position;
  if (!pos) return geometry;
  const uvs = new Float32Array(pos.count * 2);
  const spanX = COURT_MAX_X - COURT_MIN_X;
  const spanZ = COURT_MAX_Z - COURT_MIN_Z;
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = clamp01((pos.getX(i) - COURT_MIN_X) / spanX);
    uvs[i * 2 + 1] = clamp01((pos.getZ(i) - COURT_MIN_Z) / spanZ);
  }
  geometry.setAttribute('uv', new pos.constructor(uvs, 2));
  return geometry;
}

function disposeSubtree(node) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  node.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of list) {
        materials.add(mat);
        for (const key of [
          'map',
          'emissiveMap',
          'roughnessMap',
          'metalnessMap',
          'normalMap',
          'aoMap',
          'bumpMap',
        ]) {
          if (mat[key]) textures.add(mat[key]);
        }
      }
    }
    obj.shadow?.map?.dispose();
  });

  textures.forEach((tex) => tex.dispose());
  geometries.forEach((geo) => geo.dispose());
  materials.forEach((mat) => mat.dispose());
}

// Procedural fallback matching the exact 8-panel ball, court, glass hoop & player hierarchy.
function buildProceduralCourtPulse(THREE, materials) {
  const container = new THREE.Group();
  container.name = 'CourtPulse_FallbackRoot';

  // 1. Court_Floor
  const floorGeo = new THREE.BoxGeometry(
    COURT_MAX_X - COURT_MIN_X,
    0.10,
    COURT_MAX_Z - COURT_MIN_Z,
    12,
    1,
    12
  );
  floorGeo.translate(
    (COURT_MIN_X + COURT_MAX_X) * 0.5,
    -0.05,
    (COURT_MIN_Z + COURT_MAX_Z) * 0.5
  );
  encodePlanarCourtUVs(floorGeo);
  const courtFloor = new THREE.Mesh(floorGeo, materials.courtFloor);
  courtFloor.name = 'Court_Floor';
  courtFloor.receiveShadow = true;
  container.add(courtFloor);

  // 2. Court_Lines
  const linesGroup = new THREE.Group();
  linesGroup.name = 'Court_Lines';
  for (const [w, d, x, z] of [
    [8.8, 0.05, 0, -4.2],
    [0.05, 7.9, -4.4, -0.25],
    [0.05, 7.9, 4.4, -0.25],
    [8.8, 0.05, 0, 3.7],
    [0.05, 3.75, -1.45, -2.325],
    [0.05, 3.75, 1.45, -2.325],
    [2.9, 0.05, 0, -0.45],
  ]) {
    const g = new THREE.PlaneGeometry(w, d, 4, 4);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.003, z);
    encodePlanarCourtUVs(g);
    const m = new THREE.Mesh(g, materials.courtLines);
    m.receiveShadow = true;
    linesGroup.add(m);
  }
  const ftCircle = new THREE.RingGeometry(1.155, 1.205, 40);
  ftCircle.rotateX(-Math.PI / 2);
  ftCircle.translate(0, 0.003, -0.45);
  encodePlanarCourtUVs(ftCircle);
  linesGroup.add(new THREE.Mesh(ftCircle, materials.courtLines));
  container.add(linesGroup);

  // 3. Hoop_Structure, Glass, BoardLines, Rim & White Net
  const hoopStructure = new THREE.Group();
  hoopStructure.name = 'Hoop_Structure';
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.10, 3.45, 12);
  poleGeo.translate(0, 1.725, -4.45);
  const poleMesh = new THREE.Mesh(poleGeo, materials.hoopStructure);
  poleMesh.castShadow = true;
  const frameGeo = new THREE.BoxGeometry(1.84, 1.08, 0.04);
  frameGeo.translate(0, 3.4, -3.52);
  const frameMesh = new THREE.Mesh(frameGeo, materials.hoopGlass);
  frameMesh.name = 'Hoop_Glass';
  const sqGeo = new THREE.RingGeometry(0.26, 0.30, 4);
  sqGeo.rotateZ(Math.PI / 4);
  sqGeo.translate(0, 3.34, -3.48);
  const sqMesh = new THREE.Mesh(sqGeo, materials.boardLines);
  sqMesh.name = 'Hoop_BoardLines';
  hoopStructure.add(poleMesh, frameMesh, sqMesh);
  container.add(hoopStructure);

  const hoopRimNet = new THREE.Group();
  hoopRimNet.name = 'Hoop_RimNet';
  hoopRimNet.position.set(0, 3.05, -3.22);
  const rimGeo = new THREE.TorusGeometry(0.228, 0.014, 8, 28);
  rimGeo.rotateX(Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, materials.hoopRim);
  rimMesh.castShadow = true;
  const netGeo = new THREE.CylinderGeometry(0.218, 0.135, 0.43, 12, 4, true);
  netGeo.translate(0, -0.22, 0);
  const netMesh = new THREE.Mesh(netGeo, materials.hoopNet);
  netMesh.name = 'Hoop_Net';
  hoopRimNet.add(rimMesh, netMesh);
  container.add(hoopRimNet);

  // 3b. Arena_Bleachers & Crowd_Root (4 stepped tiers + musical spectators in fallback mode)
  const bleachersGroup = new THREE.Group();
  bleachersGroup.name = 'Arena_Bleachers';
  const crowdRoot = new THREE.Group();
  crowdRoot.name = 'Crowd_Root';
  const crowdRows = [];
  const crowdArms = [];
  const jerseyPalette = [
    materials.crowdTrim,
    materials.crowdGold,
    materials.crowdKit,
    materials.crowdWhite,
  ];

  let fallbackFanIdx = 0;
  for (let tier = 0; tier < 4; tier++) {
    const yTop = 0.52 + tier * 0.56;
    const zTier = -5.78 - tier * 0.72;
    const tierGeo = new THREE.BoxGeometry(10.6, yTop, 0.74);
    tierGeo.translate(0, yTop * 0.5, zTier);
    const tierMesh = new THREE.Mesh(tierGeo, materials.bleachers);
    tierMesh.receiveShadow = true;
    bleachersGroup.add(tierMesh);

    const ledGeo = new THREE.BoxGeometry(10.0, 0.03, 0.03);
    ledGeo.translate(0, yTop - 0.02, zTier + 0.37);
    bleachersGroup.add(new THREE.Mesh(ledGeo, materials.bleacherLights));

    const rowGroup = new THREE.Group();
    rowGroup.name = `Crowd_Row_${tier}`;
    const armsGroup = new THREE.Group();
    armsGroup.name = `Crowd_Arms_${tier}`;
    armsGroup.position.set(0, yTop + 0.60, zTier);

    for (const fx of [-4.2, -2.8, -1.5, 1.5, 2.8, 4.2]) {
      const phaseU = (fallbackFanIdx * 0.381966011) % 1.0;
      fallbackFanIdx += 1;

      const fanBodyGeo = new THREE.CylinderGeometry(0.15, 0.13, 0.56, 8);
      fanBodyGeo.translate(0, yTop + 0.30, zTier);
      encodeCrowdFanUVs(fanBodyGeo, phaseU, 0.85);

      const fanHeadGeo = new THREE.SphereGeometry(0.088, 8, 6);
      fanHeadGeo.translate(0, yTop + 0.74, zTier + 0.02);
      encodeCrowdFanUVs(fanHeadGeo, phaseU, 1.0);

      const fanArmGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.32, 6);
      fanArmGeo.rotateX(-0.65);
      fanArmGeo.translate(0, 0.14, 0.10);
      encodeCrowdFanUVs(fanArmGeo, phaseU, 0.9);

      const bodyM = new THREE.Mesh(fanBodyGeo, jerseyPalette[(tier + (fx > 0 ? 1 : 0)) % 4]);
      bodyM.position.x = fx;
      const headM = new THREE.Mesh(fanHeadGeo, materials.crowdSkin);
      headM.position.x = fx;
      rowGroup.add(bodyM, headM);

      for (const side of [-1, 1]) {
        const armM = new THREE.Mesh(fanArmGeo, materials.crowdArmsSkin);
        armM.position.x = fx + side * 0.18;
        armsGroup.add(armM);
      }
    }
    rowGroup.add(armsGroup);
    crowdRoot.add(rowGroup);
    crowdRows.push(rowGroup);
    crowdArms.push(armsGroup);
  }
  container.add(bleachersGroup, crowdRoot);

  // 4. Authentic 8-Panel Basketball & Matte Black Rubber Seams
  const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 32, 24);
  const ball = new THREE.Mesh(ballGeo, materials.ballLeather);
  ball.name = 'Basketball_Ball';
  ball.position.set(DRIBBLE_SPOT_X, BALL_RADIUS, DRIBBLE_SPOT_Z);
  ball.castShadow = true;
  ball.receiveShadow = true;

  const seamsGroup = new THREE.Group();
  seamsGroup.name = 'Basketball_Seams';
  const sr = BALL_RADIUS + 0.001;
  const ringX = new THREE.TorusGeometry(sr, 0.0022, 6, 48);
  ringX.rotateY(Math.PI / 2);
  const ringY = new THREE.TorusGeometry(sr, 0.0022, 6, 48);
  ringY.rotateX(Math.PI / 2);

  // Exact 8-panel basketball oval curve via TubeGeometry
  const aCoef = 0.73;
  const bCoef = 0.27;
  const cCoef = 2 * Math.sqrt(aCoef * bCoef);
  const ovalPts = [];
  for (let i = 0; i <= 72; i++) {
    const t = (i / 72) * Math.PI * 2;
    const ux = aCoef * Math.cos(t) - bCoef * Math.cos(3 * t);
    const uy = aCoef * Math.sin(t) + bCoef * Math.sin(3 * t);
    const uz = cCoef * Math.cos(2 * t);
    ovalPts.push(new THREE.Vector3(ux, uy, uz).normalize().multiplyScalar(sr));
  }
  const ovalGeo = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(ovalPts, true),
    72,
    0.0022,
    5,
    true
  );
  seamsGroup.add(
    new THREE.Mesh(ringX, materials.ballSeams),
    new THREE.Mesh(ringY, materials.ballSeams),
    new THREE.Mesh(ovalGeo, materials.ballSeams)
  );
  ball.add(seamsGroup);
  container.add(ball);

  // 5. Articulated Realistic-Stylized Player Hierarchy
  const playerRoot = new THREE.Group();
  playerRoot.name = 'Player_Root';
  playerRoot.position.set(0, 0, 0.14);
  container.add(playerRoot);

  const shoes = new THREE.Group();
  shoes.name = 'Player_Shoes';
  const shoeGeo = new THREE.BoxGeometry(0.125, 0.09, 0.28);
  shoeGeo.translate(0, 0.045, 0.03);
  const shoeR = new THREE.Mesh(shoeGeo, materials.playerWhite);
  shoeR.position.set(-0.21, 0, -0.02);
  shoeR.rotation.y = -0.10;
  shoeR.castShadow = true;
  const shoeL = new THREE.Mesh(shoeGeo, materials.playerWhite);
  shoeL.position.set(0.21, 0, 0.03);
  shoeL.rotation.y = 0.12;
  shoeL.castShadow = true;
  shoes.add(shoeR, shoeL);
  playerRoot.add(shoes);

  const shins = new THREE.Group();
  shins.name = 'Player_Shins';
  shins.position.set(0, 0.11, 0.01);
  const sockGeo = new THREE.CylinderGeometry(0.052, 0.045, 0.16, 10);
  sockGeo.translate(0, 0.08, 0);
  const calfGeo = new THREE.CylinderGeometry(0.056, 0.052, 0.27, 10);
  calfGeo.translate(0, 0.285, 0);
  for (const [sx, sz] of [
    [-0.21, -0.025],
    [0.21, 0.02],
  ]) {
    const sm = new THREE.Mesh(sockGeo, materials.playerWhite);
    sm.position.set(sx, 0, sz);
    const cm = new THREE.Mesh(calfGeo, materials.playerSkin);
    cm.position.set(sx, 0, sz);
    cm.castShadow = true;
    shins.add(sm, cm);
  }
  playerRoot.add(shins);

  const thighs = new THREE.Group();
  thighs.name = 'Player_Thighs';
  thighs.position.set(0, 0.42, 0);
  const shortGeo = new THREE.CylinderGeometry(0.09, 0.095, 0.34, 12);
  shortGeo.translate(0, 0.25, 0);
  for (const sx of [-0.18, 0.18]) {
    const m = new THREE.Mesh(shortGeo, materials.playerKit);
    m.position.set(sx, 0, 0);
    m.castShadow = true;
    thighs.add(m);
  }
  shins.add(thighs);

  const torsoGeo = new THREE.CylinderGeometry(0.185, 0.155, 0.52, 14);
  torsoGeo.scale(1, 1, 0.64);
  torsoGeo.translate(0, 0.24, 0.01);
  const torso = new THREE.Mesh(torsoGeo, materials.playerKit);
  torso.name = 'Player_Torso';
  torso.position.set(0, 0.43, 0);
  torso.castShadow = true;
  thighs.add(torso);

  const trimGeo = new THREE.TorusGeometry(0.075, 0.011, 6, 12);
  trimGeo.translate(0, 0.45, 0.09);
  const playerTrim = new THREE.Mesh(trimGeo, materials.playerTrim);
  playerTrim.name = 'Player_Trim';
  torso.add(playerTrim);

  const headGeo = new THREE.SphereGeometry(0.096, 14, 12);
  headGeo.scale(0.88, 1.16, 1.0);
  headGeo.translate(0, 0.16, 0.015);
  const head = new THREE.Mesh(headGeo, materials.playerSkin);
  head.name = 'Player_Head';
  head.position.set(0, 0.53, 0.01);
  head.castShadow = true;
  torso.add(head);

  const hbGeo = new THREE.TorusGeometry(0.092, 0.013, 6, 18);
  hbGeo.rotateX(Math.PI / 2);
  hbGeo.translate(0, 0.18, 0.014);
  const headband = new THREE.Mesh(hbGeo, materials.playerWhite);
  headband.name = 'Player_Headband';
  head.add(headband);

  const upperGeo = new THREE.CylinderGeometry(0.056, 0.042, UPPER_ARM_LEN, 10);
  upperGeo.translate(0, -UPPER_ARM_LEN * 0.5, 0);
  const foreGeo = new THREE.CylinderGeometry(0.043, 0.034, FOREARM_PALM_LEN, 10);
  foreGeo.translate(0, -FOREARM_PALM_LEN * 0.5, 0);

  const upperArmR = new THREE.Mesh(upperGeo, materials.playerSkin);
  upperArmR.name = 'Player_UpperArm_R';
  upperArmR.position.set(-0.212, 0.445, 0.012);
  upperArmR.castShadow = true;
  const forearmR = new THREE.Mesh(foreGeo, materials.playerSkin);
  forearmR.name = 'Player_Forearm_R';
  forearmR.position.set(0, -UPPER_ARM_LEN, 0);
  forearmR.castShadow = true;
  upperArmR.add(forearmR);
  torso.add(upperArmR);

  const upperArmL = new THREE.Mesh(upperGeo, materials.playerSkin);
  upperArmL.name = 'Player_UpperArm_L';
  upperArmL.position.set(0.212, 0.445, 0.012);
  upperArmL.castShadow = true;
  const forearmL = new THREE.Mesh(foreGeo, materials.playerSkin);
  forearmL.name = 'Player_Forearm_L';
  forearmL.position.set(0, -UPPER_ARM_LEN, 0);
  forearmL.castShadow = true;
  upperArmL.add(forearmL);
  torso.add(upperArmL);

  return {
    container,
    parts: {
      courtFloor,
      courtLines: linesGroup,
      bleachers: bleachersGroup,
      crowdRoot,
      crowdRows,
      crowdArms,
      hoopStructure,
      hoopBoardLines: sqMesh,
      hoopRimNet,
      ball,
      seams: seamsGroup,
      playerRoot,
      shoes,
      shins,
      thighs,
      torso,
      playerTrim,
      head,
      headband,
      upperArmR,
      forearmR,
      upperArmL,
      forearmL,
    },
  };
}

function assignMeshOnlyMaterial(node, mat, { castShadow = true, receiveShadow = true } = {}) {
  if (!node) return;
  if (node.isMesh) {
    node.material = mat;
    node.castShadow = castShadow;
    node.receiveShadow = receiveShadow;
  }
}

export function createVisualizer({ scene, THREE, features, options = {} }) {
  const root = new THREE.Group();
  root.name = 'El Pulso de la Cancha';
  root.userData.modelSource = 'fallback';
  scene.add(root);

  const waveUniforms = {
    uShockRadius: { value: 0.0 },
    uShockIntensity: { value: 0.0 },
    uSpotGlow: { value: 0.08 },
    uBallXZ: { value: new THREE.Vector2(DRIBBLE_SPOT_X, DRIBBLE_SPOT_Z) },
  };

  const crowdUniforms = {
    uCrowdTime: { value: 0.0 },
    uCrowdCheer: { value: 0.0 },
    uCrowdImpact: { value: 0.0 },
    uCrowdMotion: { value: 1.0 },
  };

  const { colorMap: courtColorMap, roughnessMap: courtRoughnessMap } =
    createHardwoodCourtTextures(THREE);
  const ballBumpMap = createBasketballPebbleTexture(THREE);
  const flashFlareMap = createFlashFlareTexture(THREE);

  const materials = {
    courtFloor: new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: courtColorMap,
      roughnessMap: courtRoughnessMap,
      emissive: '#121c30',
      emissiveIntensity: 0.08,
      roughness: 0.88,
      metalness: 0.04,
      depthTest: true,
      depthWrite: true,
    }),
    courtLines: new THREE.MeshStandardMaterial({
      color: '#f4f7fb',
      emissive: '#bcdfff',
      emissiveIntensity: 0.28,
      roughness: 0.30,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    hoopStructure: new THREE.MeshStandardMaterial({
      color: '#1b2434',
      emissive: '#090e18',
      emissiveIntensity: 0.12,
      roughness: 0.36,
      metalness: 0.62,
      depthTest: true,
      depthWrite: true,
    }),
    hoopGlass: new THREE.MeshStandardMaterial({
      color: '#d4ecff',
      emissive: '#224568',
      emissiveIntensity: 0.22,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.30,
      depthTest: true,
      depthWrite: false,
    }),
    boardLines: new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#ff5226',
      emissiveIntensity: 0.25,
      roughness: 0.24,
      metalness: 0.05,
      depthTest: true,
      depthWrite: true,
    }),
    hoopRim: new THREE.MeshStandardMaterial({
      color: '#eb4b15',
      emissive: '#ff4d12',
      emissiveIntensity: 0.35,
      roughness: 0.28,
      metalness: 0.42,
      depthTest: true,
      depthWrite: true,
    }),
    hoopNet: new THREE.MeshStandardMaterial({
      color: '#f2f5f9',
      emissive: '#b8d4f0',
      emissiveIntensity: 0.16,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    }),
    ballLeather: new THREE.MeshStandardMaterial({
      color: '#d95316',
      bumpMap: ballBumpMap,
      bumpScale: 0.0032,
      emissive: '#6e1f04',
      emissiveIntensity: 0.14,
      roughness: 0.56,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    ballSeams: new THREE.MeshStandardMaterial({
      color: '#151210',
      emissive: '#ff5a14',
      emissiveIntensity: 0.04,
      roughness: 0.46,
      metalness: 0.04,
      depthTest: true,
      depthWrite: true,
    }),
    playerSkin: new THREE.MeshStandardMaterial({
      color: '#ad6d47',
      emissive: '#241108',
      emissiveIntensity: 0.10,
      roughness: 0.54,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    playerHair: new THREE.MeshStandardMaterial({
      color: '#161312',
      roughness: 0.82,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    playerKit: new THREE.MeshStandardMaterial({
      color: '#13294b',
      emissive: '#081529',
      emissiveIntensity: 0.14,
      roughness: 0.78,
      metalness: 0.01,
      depthTest: true,
      depthWrite: true,
    }),
    playerTrim: new THREE.MeshStandardMaterial({
      color: '#d92924',
      emissive: '#ff3b24',
      emissiveIntensity: 0.30,
      roughness: 0.34,
      metalness: 0.08,
      depthTest: true,
      depthWrite: true,
    }),
    playerWhite: new THREE.MeshStandardMaterial({
      color: '#f2f4f8',
      emissive: '#9ab8d8',
      emissiveIntensity: 0.10,
      roughness: 0.44,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    bleachers: new THREE.MeshStandardMaterial({
      color: '#172236',
      emissive: '#0a1222',
      emissiveIntensity: 0.18,
      roughness: 0.70,
      metalness: 0.16,
      depthTest: true,
      depthWrite: true,
    }),
    bleacherLights: new THREE.MeshStandardMaterial({
      color: '#ffd280',
      emissive: '#ff962c',
      emissiveIntensity: 0.95,
      roughness: 0.24,
      metalness: 0.05,
      depthTest: true,
      depthWrite: true,
    }),
    crowdGold: new THREE.MeshStandardMaterial({
      color: '#ebb028',
      emissive: '#523404',
      emissiveIntensity: 0.16,
      roughness: 0.64,
      metalness: 0.04,
      depthTest: true,
      depthWrite: true,
    }),
    crowdTrim: new THREE.MeshStandardMaterial({
      color: '#d92924',
      emissive: '#ff3b24',
      emissiveIntensity: 0.28,
      roughness: 0.36,
      metalness: 0.06,
      depthTest: true,
      depthWrite: true,
    }),
    crowdKit: new THREE.MeshStandardMaterial({
      color: '#13294b',
      emissive: '#081529',
      emissiveIntensity: 0.14,
      roughness: 0.78,
      metalness: 0.01,
      depthTest: true,
      depthWrite: true,
    }),
    crowdWhite: new THREE.MeshStandardMaterial({
      color: '#f2f4f8',
      emissive: '#9ab8d8',
      emissiveIntensity: 0.10,
      roughness: 0.44,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    crowdSkin: new THREE.MeshStandardMaterial({
      color: '#ad6d47',
      emissive: '#241108',
      emissiveIntensity: 0.10,
      roughness: 0.54,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    crowdArmsSkin: new THREE.MeshStandardMaterial({
      color: '#ad6d47',
      emissive: '#241108',
      emissiveIntensity: 0.10,
      roughness: 0.54,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
    crowdPantsHair: new THREE.MeshStandardMaterial({
      color: '#161312',
      roughness: 0.82,
      metalness: 0.02,
      depthTest: true,
      depthWrite: true,
    }),
  };

  attachCourtShockwaveShader(materials.courtFloor, waveUniforms, 'vec3(0.45, 0.85, 1.0)');
  attachCourtShockwaveShader(materials.courtLines, waveUniforms, 'vec3(1.0, 0.72, 0.30)');
  for (const crowdBodyMat of [
    materials.crowdGold,
    materials.crowdTrim,
    materials.crowdKit,
    materials.crowdWhite,
    materials.crowdSkin,
    materials.crowdPantsHair,
  ]) {
    attachCrowdIndividualShader(crowdBodyMat, crowdUniforms, { isArms: false });
  }
  attachCrowdIndividualShader(materials.crowdArmsSkin, crowdUniforms, { isArms: true });

  const stageSlot = new THREE.Group();
  stageSlot.name = 'CourtPulse_Stage';
  root.add(stageSlot);

  let activeBuild = buildProceduralCourtPulse(THREE, materials);
  stageSlot.add(activeBuild.container);

  // Subtle arena atmosphere dust motes in upper rafters
  const moteCount = 180;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const u = ((i * 0.61803398875) % 1) * Math.PI * 2;
    const v = 0.15 + ((i * 0.38196601125) % 1) * 0.76;
    const radius = 12 + (i % 6) * 1.8;
    const elevation = v * (Math.PI * 0.44);
    motePositions[i * 3] = Math.cos(u) * Math.cos(elevation) * radius;
    motePositions[i * 3 + 1] = Math.sin(elevation) * radius + 1.2;
    motePositions[i * 3 + 2] = Math.sin(u) * Math.cos(elevation) * radius - 1.2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    color: '#dceeff',
    size: 0.075,
    transparent: true,
    opacity: 0.45,
    depthTest: true,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'Court_Atmosphere';
  root.add(motes);

  // Arena floodlights + warm court bounce light + hoop accent light
  const hemiLight = new THREE.HemisphereLight('#eef6ff', '#2b2118', 1.15);

  const overheadSpot = new THREE.PointLight('#fff4e4', 11.5, 24, 1.2);
  overheadSpot.position.set(0.0, 6.2, 0.9);

  const bounceLight = new THREE.PointLight('#ff8f3a', 1.8, 7.5, 1.5);
  bounceLight.position.set(DRIBBLE_SPOT_X, 0.38, DRIBBLE_SPOT_Z);

  const hoopLight = new THREE.PointLight('#ff7c38', 2.6, 12, 1.35);
  hoopLight.position.set(0.0, 3.45, -2.75);

  const crowdLight = new THREE.PointLight('#ffd9ad', 5.8, 22, 1.25);
  crowdLight.position.set(0.0, 5.2, -4.9);

  // Smartphone & camera flashlights in the bleachers twinkling clearly on treble accents (`rimGlow`)
  // Use Sprites (world-space textured billboards) instead of gl_PointSize Points so flashes are never capped on any GPU!
  const flashGroup = new THREE.Group();
  flashGroup.name = 'Crowd_Flashlights';
  const flashCount = 32;
  const flashSprites = [];
  for (let i = 0; i < flashCount; i++) {
    const tier = i % 4;
    const spread = ((i * 0.61803398875) % 1) * 2 - 1;
    const isSideWing = i >= 24;
    let fx;
    let fz;
    if (isSideWing) {
      const sideSign = i % 2 === 0 ? -1 : 1;
      fx = sideSign * (6.15 + tier * 0.42);
      fz = -3.20 - tier * 0.44 + ((i % 3) - 1) * 0.6;
    } else {
      fx = spread * 4.75 + (spread >= 0 ? 0.55 : -0.55);
      fz = -5.32 - tier * 0.72;
    }
    const fy = 1.48 + tier * 0.56 + ((i % 3) * 0.14);
    const sMat = new THREE.SpriteMaterial({
      map: flashFlareMap,
      color: i % 3 === 0 ? '#ffffff' : '#ffe8a8',
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.0,
      depthTest: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(sMat);
    sprite.position.set(fx, fy, fz);
    sprite.scale.set(0.55, 0.55, 1);
    flashGroup.add(sprite);
    flashSprites.push({
      sprite,
      mat: sMat,
      phase: ((i * 0.381966011) % 1) * Math.PI * 2,
      speed: 7.5 + (i % 5) * 2.1,
    });
  }
  root.add(flashGroup);

  // Glowing LED halo around the rim & backboard so rimGlow is unmistakably readable from every angle!
  const rimHaloGeo = new THREE.TorusGeometry(0.245, 0.022, 10, 32);
  rimHaloGeo.rotateX(Math.PI / 2);
  const rimHaloMat = new THREE.MeshBasicMaterial({
    color: '#ff9a3c',
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
  });
  const rimHalo = new THREE.Mesh(rimHaloGeo, rimHaloMat);
  rimHalo.name = 'Hoop_RimHalo';
  rimHalo.position.set(0.0, 3.05, -3.22);
  root.add(rimHalo);

  // Backboard perimeter LED frame (NBA shot-clock / accent frame reacting to treble & impacts)
  const boardLedGroup = new THREE.Group();
  boardLedGroup.name = 'Hoop_BoardLED';
  const boardLedMat = new THREE.MeshBasicMaterial({
    color: '#ff6a24',
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
  });
  const ledBars = [
    [1.88, 0.045, 0.045, 0, 3.95, -3.49],
    [1.88, 0.045, 0.045, 0, 2.86, -3.49],
    [0.045, 1.12, 0.045, -0.92, 3.405, -3.49],
    [0.045, 1.12, 0.045, 0.92, 3.405, -3.49],
  ];
  for (const [w, h, d, x, y, z] of ledBars) {
    const g = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(g, boardLedMat);
    m.position.set(x, y, z);
    boardLedGroup.add(m);
  }
  root.add(boardLedGroup);

  const keyLight = new THREE.DirectionalLight('#fff8ef', 2.15);
  keyLight.position.set(3.6, 8.4, 4.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.8;
  keyLight.shadow.camera.far = 26;
  keyLight.shadow.camera.left = -6.8;
  keyLight.shadow.camera.right = 6.8;
  keyLight.shadow.camera.top = 6.8;
  keyLight.shadow.camera.bottom = -6.8;
  keyLight.shadow.normalBias = 0.02;

  root.add(hemiLight, overheadSpot, bounceLight, hoopLight, crowdLight, keyLight);

  // Reusable scratch math objects for zero-GC 2-bone analytical arm IK
  const vShoulder = new THREE.Vector3();
  const vToTarget = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const vBend = new THREE.Vector3();
  const vElbow = new THREE.Vector3();
  const vUDirLocal = new THREE.Vector3();
  const vFDirWorld = new THREE.Vector3();
  const vFDirLocal = new THREE.Vector3();
  const vPalmLocal = new THREE.Vector3();
  const vX = new THREE.Vector3();
  const vY = new THREE.Vector3();
  const vZ = new THREE.Vector3();
  const vDown = new THREE.Vector3(0, -1, 0);
  const qTorsoWorld = new THREE.Quaternion();
  const qTorsoInv = new THREE.Quaternion();
  const qUpperWorld = new THREE.Quaternion();
  const qUpperInv = new THREE.Quaternion();
  const mBasis = new THREE.Matrix4();

  function solveTwoBoneArmIK(torso, upperArm, forearm, targetWorld, poleWorld, palmNormalWorld) {
    torso.getWorldQuaternion(qTorsoWorld);
    qTorsoInv.copy(qTorsoWorld).invert();

    vShoulder.copy(upperArm.position);
    torso.localToWorld(vShoulder);

    vToTarget.subVectors(targetWorld, vShoulder);
    const maxReach = UPPER_ARM_LEN + FOREARM_PALM_LEN - 0.005;
    const dist = clamp(vToTarget.length(), 0.09, maxReach);
    vDir.copy(vToTarget).normalize();

    const cosAlpha = clamp(
      (UPPER_ARM_LEN * UPPER_ARM_LEN + dist * dist - FOREARM_PALM_LEN * FOREARM_PALM_LEN) /
        (2 * UPPER_ARM_LEN * dist),
      -1,
      1
    );
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    vBend.copy(poleWorld).addScaledVector(vDir, -poleWorld.dot(vDir));
    if (vBend.lengthSq() < 1e-5) vBend.set(0, 0, -1);
    vBend.normalize();

    vElbow
      .copy(vShoulder)
      .addScaledVector(vDir, UPPER_ARM_LEN * cosAlpha)
      .addScaledVector(vBend, UPPER_ARM_LEN * sinAlpha);

    // Orient upperArm so local -Y points from shoulder to elbow
    vUDirLocal.subVectors(vElbow, vShoulder).normalize().applyQuaternion(qTorsoInv);
    upperArm.quaternion.setFromUnitVectors(vDown, vUDirLocal);

    qUpperWorld.multiplyQuaternions(qTorsoWorld, upperArm.quaternion);
    qUpperInv.copy(qUpperWorld).invert();

    // Orient forearm so local -Y points from elbow to targetWorld AND local -Z (palm) faces palmNormalWorld
    vFDirWorld.subVectors(targetWorld, vElbow);
    if (vFDirWorld.lengthSq() < 1e-5) vFDirWorld.set(0, -1, 0);
    vFDirLocal.copy(vFDirWorld).normalize().applyQuaternion(qUpperInv);

    vY.copy(vFDirLocal).negate(); // local +Y is opposite forearm extension (-Y)
    vPalmLocal.copy(palmNormalWorld).normalize().applyQuaternion(qUpperInv).negate(); // local +Z = -palmNormal
    vZ.copy(vPalmLocal).addScaledVector(vY, -vPalmLocal.dot(vY));
    if (vZ.lengthSq() < 1e-5) vZ.set(0, 0, 1);
    vZ.normalize();
    vX.crossVectors(vY, vZ).normalize();
    vZ.crossVectors(vX, vY).normalize();

    mBasis.makeBasis(vX, vY, vZ);
    forearm.quaternion.setFromRotationMatrix(mBasis);
  }

  let disposed = false;
  let lastValues = { ...DEFAULT_VALUES };

  const shouldLoadGlb =
    options.loadGlb !== false &&
    !options.forceFallback &&
    typeof window !== 'undefined' &&
    typeof fetch === 'function';

  const modelUrl =
    options.modelUrl ?? `${import.meta.env?.BASE_URL || '/'}models/pulso_cancha.glb`;

  if (options.forceFallback) {
    options.onModelStatus?.({
      source: 'fallback',
      fallback: true,
      message: 'Modo de respaldo procedural activo para El Pulso de la Cancha.',
    });
  } else if (shouldLoadGlb) {
    const loader = options.loader ?? new GLTFLoader();
    loader.load(
      modelUrl,
      (gltf) => {
        if (disposed) {
          disposeSubtree(gltf.scene);
          return;
        }
        const loadedScene = gltf.scene;
        const missing = REQUIRED_NODE_NAMES.filter((name) => !loadedScene.getObjectByName(name));
        if (missing.length > 0) {
          disposeSubtree(loadedScene);
          root.userData.modelSource = 'fallback';
          options.onModelStatus?.({
            source: 'fallback',
            fallback: true,
            message:
              'Aviso: pulso_cancha.glb no contenía las sub-mallas articuladas esperadas; usando geometría procedural de respaldo.',
          });
          return;
        }

        const oldGltfMaterials = new Set();
        loadedScene.traverse((obj) => {
          if (obj.isMesh && obj.material) {
            (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) =>
              oldGltfMaterials.add(m)
            );
          }
        });

        const byName = (n) => loadedScene.getObjectByName(n);
        const crowdRows = [0, 1, 2, 3].map((t) => byName(`Crowd_Row_${t}`)).filter(Boolean);
        const crowdArms = [0, 1, 2, 3].map((t) => byName(`Crowd_Arms_${t}`)).filter(Boolean);
        const parts = {
          courtFloor: byName('Court_Floor'),
          courtLines: byName('Court_Lines'),
          bleachers: byName('Arena_Bleachers'),
          bleacherLights: byName('Arena_BleacherLights'),
          crowdRoot: byName('Crowd_Root'),
          crowdRows,
          crowdArms,
          hoopStructure: byName('Hoop_Structure'),
          hoopGlass: byName('Hoop_Glass'),
          hoopBoardLines: byName('Hoop_BoardLines'),
          hoopRimNet: byName('Hoop_RimNet'),
          hoopNet: byName('Hoop_Net'),
          ball: byName('Basketball_Ball'),
          seams: byName('Basketball_Seams'),
          playerRoot: byName('Player_Root'),
          shoes: byName('Player_Shoes'),
          shoeUppers: byName('Player_ShoeUppers'),
          shins: byName('Player_Shins'),
          socks: byName('Player_Socks'),
          thighs: byName('Player_Thighs'),
          kneesSkin: byName('Player_KneesSkin'),
          shortsTrim: byName('Player_ShortsTrim'),
          torso: byName('Player_Torso'),
          shouldersSkin: byName('Player_ShouldersSkin'),
          playerTrim: byName('Player_Trim'),
          head: byName('Player_Head'),
          hair: byName('Player_Hair'),
          headband: byName('Player_Headband'),
          upperArmR: byName('Player_UpperArm_R'),
          forearmR: byName('Player_Forearm_R'),
          wristbandR: byName('Player_Wristband_R'),
          upperArmL: byName('Player_UpperArm_L'),
          forearmL: byName('Player_Forearm_L'),
          wristbandL: byName('Player_Wristband_L'),
        };

        assignMeshOnlyMaterial(parts.courtFloor, materials.courtFloor, {
          castShadow: false,
          receiveShadow: true,
        });
        assignMeshOnlyMaterial(parts.courtLines, materials.courtLines, {
          castShadow: false,
          receiveShadow: true,
        });
        assignMeshOnlyMaterial(parts.bleachers, materials.bleachers, {
          castShadow: false,
          receiveShadow: true,
        });
        assignMeshOnlyMaterial(parts.bleacherLights, materials.bleacherLights, {
          castShadow: false,
          receiveShadow: false,
        });
        const crowdPalette = [
          materials.crowdTrim,
          materials.crowdGold,
          materials.crowdKit,
          materials.crowdWhite,
        ];
        for (let t = 0; t < 4; t++) {
          assignMeshOnlyMaterial(
            byName(`Crowd_JerseysA_${t}`),
            crowdPalette[t % crowdPalette.length]
          );
          assignMeshOnlyMaterial(
            byName(`Crowd_JerseysB_${t}`),
            crowdPalette[(t + 1) % crowdPalette.length]
          );
          assignMeshOnlyMaterial(byName(`Crowd_Skin_${t}`), materials.crowdSkin);
          assignMeshOnlyMaterial(byName(`Crowd_PantsHair_${t}`), materials.crowdPantsHair);
          assignMeshOnlyMaterial(byName(`Crowd_Arms_${t}`), materials.crowdArmsSkin);
        }
        assignMeshOnlyMaterial(parts.hoopStructure, materials.hoopStructure);
        assignMeshOnlyMaterial(parts.hoopGlass, materials.hoopGlass, {
          castShadow: false,
          receiveShadow: false,
        });
        assignMeshOnlyMaterial(parts.hoopBoardLines, materials.boardLines, {
          castShadow: false,
          receiveShadow: false,
        });
        assignMeshOnlyMaterial(parts.hoopRimNet, materials.hoopRim);
        assignMeshOnlyMaterial(parts.hoopNet, materials.hoopNet, {
          castShadow: true,
          receiveShadow: false,
        });
        assignMeshOnlyMaterial(parts.ball, materials.ballLeather);
        assignMeshOnlyMaterial(parts.seams, materials.ballSeams, {
          castShadow: false,
          receiveShadow: false,
        });

        assignMeshOnlyMaterial(parts.shoes, materials.playerWhite);
        assignMeshOnlyMaterial(parts.shoeUppers, materials.playerTrim);
        assignMeshOnlyMaterial(parts.shins, materials.playerSkin);
        assignMeshOnlyMaterial(parts.socks, materials.playerWhite);
        assignMeshOnlyMaterial(parts.thighs, materials.playerKit);
        assignMeshOnlyMaterial(parts.kneesSkin, materials.playerSkin);
        assignMeshOnlyMaterial(parts.shortsTrim, materials.playerTrim);
        assignMeshOnlyMaterial(parts.torso, materials.playerKit);
        assignMeshOnlyMaterial(parts.shouldersSkin, materials.playerSkin);
        assignMeshOnlyMaterial(parts.playerTrim, materials.playerTrim);
        assignMeshOnlyMaterial(parts.head, materials.playerSkin);
        assignMeshOnlyMaterial(parts.hair, materials.playerHair);
        assignMeshOnlyMaterial(parts.headband, materials.playerWhite);
        assignMeshOnlyMaterial(parts.upperArmR, materials.playerSkin);
        assignMeshOnlyMaterial(parts.forearmR, materials.playerSkin);
        assignMeshOnlyMaterial(parts.wristbandR, materials.playerTrim);
        assignMeshOnlyMaterial(parts.upperArmL, materials.playerSkin);
        assignMeshOnlyMaterial(parts.forearmL, materials.playerSkin);
        assignMeshOnlyMaterial(parts.wristbandL, materials.playerTrim);

        oldGltfMaterials.forEach((m) => m.dispose());

        const fallbackGeos = new Set();
        activeBuild.container.traverse((obj) => {
          if (obj.geometry) fallbackGeos.add(obj.geometry);
        });
        stageSlot.remove(activeBuild.container);
        fallbackGeos.forEach((g) => g.dispose());

        loadedScene.name = 'CourtPulse_GLBRoot';
        stageSlot.add(loadedScene);
        activeBuild = { container: loadedScene, parts };
        root.userData.modelSource = 'glb';
        options.onModelStatus?.({ source: 'glb', fallback: false, message: '' });
      },
      undefined,
      () => {
        if (disposed) return;
        root.userData.modelSource = 'fallback';
        options.onModelStatus?.({
          source: 'fallback',
          fallback: true,
          message:
            'Aviso: no se pudo cargar pulso_cancha.glb; se muestra la geometría procedural de respaldo.',
        });
      }
    );
  }

  const vTargetR = new THREE.Vector3();
  const vTargetL = new THREE.Vector3();
  const vPoleR = new THREE.Vector3(-0.38, -0.22, -0.90).normalize();
  const vPoleL = new THREE.Vector3(0.38, -0.22, -0.90).normalize();
  const vPalmDown = new THREE.Vector3(0, -1, 0.18).normalize();
  const vPalmGuardR = new THREE.Vector3(0.35, -0.55, 0.75).normalize();
  const vPalmGuardL = new THREE.Vector3(-0.35, -0.55, 0.75).normalize();
  const vPalmBlendR = new THREE.Vector3();
  const vPalmBlendL = new THREE.Vector3();

  function applyPoisedStance(parts) {
    const shinPitch = 0.24;
    const thighBack = 0.30;
    const torsoLean = 0.24;
    parts.shins.rotation.set(shinPitch, 0, 0);
    parts.thighs.rotation.set(-(shinPitch + thighBack), 0, 0);
    parts.torso.rotation.set(thighBack + torsoLean, 0.06, 0.05);
    parts.head.rotation.set(-0.16, -0.04, 0);
    parts.playerRoot.updateMatrixWorld(true);

    const restBallX = -0.22;
    const restBallY = 0.80;
    parts.ball.position.set(restBallX, restBallY, DRIBBLE_SPOT_Z);
    parts.ball.scale.set(1, 1, 1);
    parts.ball.rotation.set(0, 0, 0);

    vTargetR.set(restBallX, restBallY + BALL_RADIUS + 0.005, DRIBBLE_SPOT_Z);
    vTargetL.set(0.24, 0.98, 0.40);
    solveTwoBoneArmIK(parts.torso, parts.upperArmR, parts.forearmR, vTargetR, vPoleR, vPalmDown);
    solveTwoBoneArmIK(parts.torso, parts.upperArmL, parts.forearmL, vTargetL, vPoleL, vPalmGuardL);

    parts.hoopRimNet.rotation.set(0, 0, 0);
    parts.hoopRimNet.scale.set(1, 1, 1);
    for (let t = 0; t < (parts.crowdRows?.length ?? 0); t++) {
      parts.crowdRows[t].position.set(0, 0, 0);
      parts.crowdRows[t].rotation.set(0, 0, 0);
      if (parts.crowdArms?.[t]) {
        parts.crowdArms[t].rotation.set(0.24, 0, 0);
      }
    }
  }

  return {
    update({ values = DEFAULT_VALUES, time = 0, motionTime = time, reducedMotion = false }) {
      if (disposed) return;
      const still = Boolean(reducedMotion || options.reducedMotion);

      // Compatible both with CourtPulseSim outputs and with the shared Tidal Orrery host contract
      const mapped =
        'ballHeight' in values
          ? values
          : {
              ballHeight: clamp01(Math.abs(Math.sin(time * 4.2)) * clamp01((features?.rms ?? 0) * 10)),
              floorImpact: clamp01(features?.beatPulse ?? ((values.coreScale ?? 0.72) - 0.72) / 0.58),
              playerCrouch: clamp01(((values.aperture ?? 0.12) - 0.12) / 1.10),
              armDrive: clamp01(((values.coreScale ?? 0.72) - 0.72) / 0.58),
              crossover: clamp01(((values.assemblyTwist ?? 0) / 0.55)),
              crowdCheer: clamp01(features?.midEnergy ?? features?.rms ?? 0),
              rimGlow: clamp01(((values.radiance ?? 0.15) - 0.15) / 1.10),
              courtGlow: clamp01(features?.rms ?? 0),
              onsetPulse: clamp01(features?.beatPulse ?? 0),
            };

      const ballH = clamp01(mapped.ballHeight);
      const impact = clamp01(mapped.floorImpact);
      const crouch = clamp01(mapped.playerCrouch);
      const armDrive = clamp01(mapped.armDrive);
      const cross = clamp01(mapped.crossover);
      const rimGlow = clamp01(mapped.rimGlow);
      const courtGlow = clamp01(mapped.courtGlow);
      const crowdCheer = clamp01(mapped.crowdCheer ?? courtGlow);
      const onsetPulse = clamp01(mapped.onsetPulse ?? impact);
      lastValues = {
        ballHeight: ballH,
        floorImpact: impact,
        playerCrouch: crouch,
        armDrive,
        crossover: cross,
        crowdCheer,
        rimGlow,
        courtGlow,
        onsetPulse,
      };

      const parts = activeBuild.parts;

      // 1. Court impact wave, per-spectator GPU crowd uniforms & lighting response across all 4 bands
      waveUniforms.uShockRadius.value = clamp01((1.0 - impact) * 0.68);
      waveUniforms.uShockIntensity.value = impact * 1.45;
      waveUniforms.uSpotGlow.value = 0.05 + courtGlow * 0.25 + impact * 0.50;

      crowdUniforms.uCrowdTime.value = still ? 0.0 : motionTime;
      crowdUniforms.uCrowdCheer.value = crowdCheer;
      crowdUniforms.uCrowdImpact.value = impact;
      crowdUniforms.uCrowdMotion.value = still ? 0.0 : 1.0;

      const rmsReading = clamp01(features?.rms ?? 0);
      materials.courtFloor.emissiveIntensity = 0.06 + courtGlow * 0.16;
      materials.courtLines.emissiveIntensity = 0.22 + courtGlow * 0.65 + impact * 0.55;
      materials.boardLines.emissiveIntensity = 0.45 + rimGlow * 4.20 + impact * 0.45;
      materials.hoopGlass.emissiveIntensity = 0.24 + rimGlow * 1.45;
      materials.hoopRim.emissiveIntensity = 0.65 + rimGlow * 4.50 + impact * 0.75;
      materials.hoopNet.emissiveIntensity = 0.16 + rimGlow * 1.15;
      materials.ballSeams.emissiveIntensity = 0.02 + rimGlow * 0.75 + impact * 0.25;
      materials.playerTrim.emissiveIntensity = 0.24 + courtGlow * 0.70 + rimGlow * 0.85;
      materials.crowdTrim.emissiveIntensity = 0.22 + crowdCheer * 0.90;
      materials.crowdGold.emissiveIntensity = 0.14 + crowdCheer * 0.75;
      materials.bleacherLights.emissiveIntensity = 0.70 + crowdCheer * 1.65 + impact * 0.85;

      overheadSpot.intensity = 10.5 + courtGlow * 9.5 + rmsReading * 3.0;
      bounceLight.intensity = 1.2 + impact * 8.0;
      hoopLight.intensity = 3.2 + rimGlow * 22.0 + impact * 4.5 + courtGlow * 1.5;
      crowdLight.intensity = 4.8 + crowdCheer * 10.5 + rimGlow * 5.0 + impact * 2.5;

      // Glowing rim halo & NBA backboard LED frame (0.0 in silence; bright pulse on treble + bounce accents)
      const hoopPulse = clamp01(rimGlow * 1.45 + impact * 0.35 + onsetPulse * 0.25);
      rimHaloMat.opacity = hoopPulse * 0.96;
      rimHalo.scale.setScalar(still ? 1.0 : 1.0 + hoopPulse * 0.14);
      boardLedMat.opacity = hoopPulse * 0.94;

      // Crisp camera/smartphone flash strobes across the bleachers:
      // Strictly 0.0 opacity in silence (`flashEnergy === 0`) and bright individual flashes when music hits!
      const flashEnergy = clamp01(rimGlow * 1.55 + impact * 0.38 + onsetPulse * 0.32);
      for (let i = 0; i < flashSprites.length; i++) {
        const f = flashSprites[i];
        if (flashEnergy <= 0.001) {
          f.mat.opacity = 0.0;
          continue;
        }
        const twinkle = still
          ? 0.55
          : Math.pow(Math.max(0, Math.sin(motionTime * f.speed + f.phase)), 3.0);
        f.mat.opacity = clamp01(twinkle * flashEnergy * 1.35);
        if (!still) {
          const s = 0.32 + twinkle * flashEnergy * 1.15;
          f.sprite.scale.set(s, s, 1);
        }
      }
      moteMat.opacity = 0.35 + courtGlow * 0.30;

      // 2. Two-link planted leg kinematics + Two-bone analytical hand-to-ball IK
      if (still) {
        motes.rotation.set(0, 0, 0);
        waveUniforms.uBallXZ.value.set(-0.22, DRIBBLE_SPOT_Z);
        bounceLight.position.set(-0.22, 0.38, DRIBBLE_SPOT_Z);
        applyPoisedStance(parts);
      } else {
        const crossMid = 4.0 * cross * (1.0 - cross);
        const side = 1.0 - 2.0 * cross; // +1 = Right hand (-X), -1 = Left hand (+X)
        const idleBreath = Math.sin(motionTime * 1.85) * 0.018;

        // Planted two-segment leg bend (shoes never clip or slide on the hardwood!)
        const shinPitch = 0.22 + crouch * 0.24 + idleBreath;
        const thighBack = 0.27 + crouch * 0.30 + idleBreath * 1.05;
        parts.shins.rotation.set(shinPitch, 0, 0);
        parts.thighs.rotation.set(-(shinPitch + thighBack), 0, 0);

        const torsoLean = 0.23 + crouch * 0.17 + armDrive * 0.05;
        parts.torso.rotation.set(
          thighBack + torsoLean,
          side * (0.08 + armDrive * 0.05),
          side * (0.05 + crouch * 0.05)
        );
        parts.head.rotation.set(
          -0.15 - crouch * 0.07 + armDrive * 0.05,
          -side * 0.08,
          -side * 0.025
        );
        parts.playerRoot.updateMatrixWorld(true);

        // Compute dynamic waist/hand dribble pocket height from current shoulder height
        vShoulder.copy(parts.upperArmR.position);
        parts.torso.localToWorld(vShoulder);
        const palmApexY = clamp(vShoulder.y - 0.34 - crossMid * 0.08, 0.72, 0.98);
        const ballApexY = palmApexY - BALL_RADIUS;

        // Basketball exact position: touches floor (y = BALL_RADIUS*scaleY) at ballH=0
        // and touches the underside of the player's palm (ballApexY) at ballH=1!
        const ballX = (cross * 2.0 - 1.0) * 0.22;
        const ballZ = DRIBBLE_SPOT_Z - crossMid * 0.05;
        const contactFactor = Math.max(0, 1.0 - ballH / 0.12);
        const squash = impact * contactFactor * 0.20;
        const scaleY = 1.0 - squash;
        const scaleXZ = 1.0 + squash * 0.55;
        const floorCenterY = BALL_RADIUS * scaleY;
        const ballY = lerp(floorCenterY, ballApexY, ballH);

        parts.ball.position.set(ballX, ballY, ballZ);
        parts.ball.scale.set(scaleXZ, scaleY, scaleXZ);
        parts.ball.rotation.set(
          -(motionTime * 2.8 + ballH * 1.8) * (0.35 + courtGlow * 0.85),
          cross * 0.65,
          side * ballH * 0.35
        );

        waveUniforms.uBallXZ.value.set(ballX, ballZ);
        bounceLight.position.set(ballX, Math.max(0.20, ballY + 0.14), ballZ);

        // Active hand target: wraps directly onto the top of the ball near apex (ballH > 0.62)
        // and snaps downward in follow-through as the ball leaves the fingertips toward the court!
        const contactFollow = smoothFollowY(ballH, ballY + BALL_RADIUS, palmApexY, armDrive);

        const rightWeight = 1.0 - cross;
        const leftWeight = cross;

        // Right hand target (blends smoothly between active dribble pocket & protective guard bar)
        vTargetR.set(
          lerp(-0.25, ballX, rightWeight),
          lerp(palmApexY + 0.08, contactFollow, rightWeight),
          lerp(0.38, ballZ, rightWeight)
        );
        vPalmBlendR.copy(vPalmGuardR).lerp(vPalmDown, rightWeight).normalize();
        solveTwoBoneArmIK(
          parts.torso,
          parts.upperArmR,
          parts.forearmR,
          vTargetR,
          vPoleR,
          vPalmBlendR
        );

        // Left hand target (mirror blend for left-hand dribble & crossover catch)
        vTargetL.set(
          lerp(0.25, ballX, leftWeight),
          lerp(palmApexY + 0.08, contactFollow, leftWeight),
          lerp(0.38, ballZ, leftWeight)
        );
        vPalmBlendL.copy(vPalmGuardL).lerp(vPalmDown, leftWeight).normalize();
        solveTwoBoneArmIK(
          parts.torso,
          parts.upperArmL,
          parts.forearmL,
          vTargetL,
          vPoleL,
          vPalmBlendL
        );

        // Subtle nylon net sway on treble accents
        if (parts.hoopNet) {
          parts.hoopNet.scale.set(1 + rimGlow * 0.03, 1 + rimGlow * 0.06, 1 + rimGlow * 0.03);
        }
        parts.hoopRimNet.rotation.z = Math.sin(time * 9.0) * rimGlow * 0.018;

        // 3. Bleacher Spectators: tier-level wave driven by `crowdCheer` (250-2000 Hz mids)
        // layered atop the per-spectator GPU vertex phase offsets (`uv.x`)!
        const rowCount = parts.crowdRows?.length ?? 0;
        for (let t = 0; t < rowCount; t++) {
          const row = parts.crowdRows[t];
          const arms = parts.crowdArms?.[t];
          const lag = t * 0.58;
          const rhythmWave = Math.max(0, Math.sin(time * 5.6 - lag));
          const idleSway = Math.sin(motionTime * 1.4 + t * 0.9) * 0.010;

          const jumpY = impact * Math.max(0.03, 0.08 - t * 0.012) + crowdCheer * rhythmWave * 0.065;
          row.position.set(
            Math.sin(time * 2.8 + t * 1.1) * crowdCheer * 0.028 + idleSway,
            jumpY,
            0
          );
          row.rotation.set(crowdCheer * 0.045 + impact * 0.04, 0, 0);

          if (arms) {
            // Swing arms from relaxed clap (+0.26 rad) up into full overhead stadium cheer (-0.82 rad)
            const cheerLift =
              0.26 -
              crowdCheer * 0.62 -
              rhythmWave * (0.18 + rimGlow * 0.28) -
              impact * 0.26 -
              Math.abs(idleSway) * 1.2;
            const armWaveZ = Math.sin(time * 6.4 - lag) * (crowdCheer * 0.12 + rimGlow * 0.12);
            arms.rotation.set(clamp(cheerLift, -0.88, 0.30), 0, armWaveZ);
          }
        }

        motes.rotation.y = motionTime * 0.02;
      }

      root.userData.lastValues = lastValues;
    },

    resize({ width, height, pixelRatio }) {
      if (disposed) return;
      root.userData.viewport = { width, height, pixelRatio };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      disposeSubtree(root);
      root.clear();
    },
  };
}

// Smoothly couples the palm to the top of the basketball in the upper stroke (`ballH >= 0.58`)
// while completing a realistic wrist follow-through (`palmApexY - 0.17m`) as the ball hits the floor.
function smoothFollowY(ballH, ballTopY, palmApexY, armDrive) {
  const followThroughFloorY = palmApexY - 0.16 - armDrive * 0.04;
  if (ballH >= 0.60) {
    const t = (ballH - 0.60) / 0.40;
    const blend = t * t * (3.0 - 2.0 * t);
    return lerp(followThroughFloorY, ballTopY, blend);
  }
  const t = ballH / 0.60;
  return followThroughFloorY + Math.sin(t * Math.PI * 0.5) * 0.025;
}
