// Traffic light: Rust picks which lamps are lit from the tone bands (values.lamps bitmask);
// this module only draws them. The host supplies measured features and Rust-mapped values.
const LAMPS = [
  { name: 'Red lamp', color: '#ff3b30', y: 0.75 },   // bit 1 · bass
  { name: 'Amber lamp', color: '#ffb000', y: 0 },    // bit 2 · mid
  { name: 'Green lamp', color: '#30d158', y: -0.75 }, // bit 4 · high
];
const OFF_GLOW = 0.04; // Off lamps stay faintly visible so the three-lamp shape still reads.

export function createVisualizer({ scene, THREE, features, options = {} }) {
  const root = new THREE.Group();
  root.name = 'Traffic light';
  scene.add(root);
  const body = new THREE.MeshStandardMaterial({ color: '#1f2a2a', metalness: 0.55, roughness: 0.45 });
  const pole = new THREE.MeshStandardMaterial({ color: '#56605e', metalness: 0.7, roughness: 0.35 });
  const addMesh = (geometry, material, parent = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const floorY = -1.69; // road level
  const curb = 0.12;
  const groundY = floorY + curb; // lights stand on the sidewalk

  // Intersection layout. The main road runs along x; the side street runs along z on the left.
  // Both roads run past the camera far plane (80) and fade into fog (fully opaque at 70), so
  // the street reads as reaching the horizon.
  const far = -90, edge = 90;
  const curbFront = 0.6, curbLeft = -4.8; // near curbs of the main road and side street
  const sideStreetX = curbLeft - 10; // side street is 10 units wide
  const farCurb = curbFront + 11; // main road is 11 units wide
  const near = 90;
  const walkSide = 5, walkFront = 5.6; // sidewalk widths (along the side street, along the main road)
  const zebraGap = 1.5; // crosswalks are set back from the intersection by this much

  // Shared geometry and materials for the four traffic lights. Materials are shared, so one
  // update per lamp colour drives every light at once.
  const postHeight = 4.4;
  // The post runs 0.15 past the head base, into the housing (its bottom is 0.05 above), so no gap shows.
  const POST_INTO_HOUSING = 0.15;
  const postGeometry = new THREE.CylinderGeometry(0.1, 0.12, postHeight + POST_INTO_HOUSING, 16);
  const housingGeometry = new THREE.BoxGeometry(0.95, 2.4, 0.6);
  // The housing (lamps, rims, visors, glows) is drawn at 75%; its bottom stays 0.05 above the post.
  const HOUSING_SCALE = 0.75;
  const housingBottom = 0.05, housingCentre = housingBottom + 1.2 * HOUSING_SCALE;
  const lampGeometry = new THREE.SphereGeometry(0.28, 32, 16);
  const rimGeometry = new THREE.TorusGeometry(0.31, 0.03, 8, 48);
  // Half-cylinder hood over the top of each lamp: occludes it from high and side views (depth test).
  const visorGeometry = new THREE.CylinderGeometry(0.34, 0.34, 0.38, 32, 1, true, Math.PI / 2, Math.PI);
  const visorMaterial = new THREE.MeshStandardMaterial({ color: '#1f2a2a', metalness: 0.55, roughness: 0.45, side: THREE.DoubleSide });
  const lampMaterials = LAMPS.map(({ color }) => new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.3), emissive: color, emissiveIntensity: OFF_GLOW,
    metalness: 0.1, roughness: 0.25,
  }));
  // Soft round halo in front of each lamp. Brightness shows as glow size/strength instead of
  // pushing the lamp's emissive so high that tone mapping washes its colour out to pastel.
  // A round white texture whose alpha falls off by fade(r), r = 0 at the centre to 1 at the rim.
  // Built from raw pixels (no canvas), so it also works in Node tests.
  const radialTexture = (fade, size = 64) => {
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2);
        pixels.set([255, 255, 255, Math.round(255 * fade(r))], (y * size + x) * 4);
      }
    }
    const texture = new THREE.DataTexture(pixels, size, size);
    texture.needsUpdate = true;
    return texture;
  };
  const glowTexture = radialTexture((r) => Math.max(0, 1 - r) ** 2);
  // Glow strength per lamp colour, set in update(). Each halo has its own material so it can
  // also fade by viewing angle: a lamp's glow is not visible from behind its housing.
  const glowStrength = [0, 0, 0];
  const glowFacing = new THREE.Vector3();
  const glowToCamera = new THREE.Vector3();
  const makeGlow = (i, color) => {
    const material = new THREE.SpriteMaterial({
      map: glowTexture, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0,
    });
    const glow = new THREE.Sprite(material);
    glow.onBeforeRender = (renderer, scene, camera) => {
      // Light's facing (its local +z in world) against the direction to the camera.
      glowFacing.set(0, 0, 1).transformDirection(glow.matrixWorld);
      glowToCamera.setFromMatrixPosition(glow.matrixWorld).subVectors(camera.position, glowToCamera).normalize();
      const front = Math.min(1, Math.max(0, glowFacing.dot(glowToCamera) * 2)); // full glow within ~60° of the front
      material.opacity = glowStrength[i] * front;
    };
    return glow;
  };
  const signalBoxGeometry = new THREE.BoxGeometry(0.5, 0.8, 0.3);
  const signalHoodGeometry = new THREE.BoxGeometry(0.56, 0.03, 0.1);
  const polygon = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const figureHead = (x) => new THREE.Shape().absarc(x, 0.11, 0.035, 0, Math.PI * 2);
  const standing = new THREE.ShapeGeometry([
    figureHead(0),
    polygon([[-0.045, -0.03], [0.045, -0.03], [0.045, 0.07], [-0.045, 0.07]]),
    polygon([[-0.04, -0.15], [-0.008, -0.15], [-0.008, -0.03], [-0.04, -0.03]]),
    polygon([[0.008, -0.15], [0.04, -0.15], [0.04, -0.03], [0.008, -0.03]]),
  ]);
  const walking = new THREE.ShapeGeometry([
    figureHead(0.025),
    polygon([[-0.015, -0.03], [0.025, -0.03], [0.045, 0.07], [0.005, 0.07]]),
    polygon([[-0.005, -0.03], [0.025, -0.03], [0.085, -0.15], [0.05, -0.15]]),
    polygon([[-0.015, -0.03], [0.015, -0.03], [-0.035, -0.15], [-0.07, -0.15]]),
    polygon([[0.03, 0.065], [0.045, 0.05], [0.1, 0.0], [0.085, -0.012]]),
    polygon([[0.0, 0.065], [0.015, 0.05], [-0.045, 0.005], [-0.055, 0.02]]),
  ]);
  const lensGeometry = new THREE.PlaneGeometry(0.34, 0.34);
  const lensMaterial = new THREE.MeshStandardMaterial({ color: '#050808', roughness: 0.6 });
  const waitSignal = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ff3b30', emissiveIntensity: OFF_GLOW });
  const walkSignal = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#30d158', emissiveIntensity: OFF_GLOW });

  const heads = []; // every light's head group (light A's carries the pigeon)
  const spill = []; // coloured point lights, on the main light only (12 would cost every pixel)
  // One traffic light at (x, z): post, head with three lamps, and a pedestrian signal
  // on the post. Directions are world angles around y, where 0 = toward +z and π/2 = toward +x.
  // `facing` turns the lamps; `signalFacing` turns the pedestrian signal.
  const buildLight = (name, x, z, facing, signalFacing, withSpill) => {
    const unit = new THREE.Group();
    unit.name = name;
    unit.position.set(x, 0, z);
    unit.rotation.y = facing;
    root.add(unit);
    addMesh(postGeometry, pole, unit).position.y = groundY + (postHeight + POST_INTO_HOUSING) / 2;
    // Head group sits at the top of the post.
    const head = new THREE.Group();
    head.position.y = groundY + postHeight;
    unit.add(head);
    heads.push(head);
    const housing = new THREE.Group();
    housing.position.y = housingCentre;
    housing.scale.setScalar(HOUSING_SCALE);
    head.add(housing);
    addMesh(housingGeometry, body, housing);
    LAMPS.forEach(({ name: lampName, color, y }, i) => {
      const lamp = addMesh(lampGeometry, lampMaterials[i], housing);
      lamp.name = lampName;
      lamp.position.set(0, y, 0.2);
      lamp.castShadow = false;
      addMesh(rimGeometry, pole, housing).position.set(0, y, 0.3);
      const visor = addMesh(visorGeometry, visorMaterial, housing);
      visor.rotation.x = Math.PI / 2;
      visor.position.set(0, y, 0.3 + 0.19);
      const glow = makeGlow(i, color);
      glow.position.set(0, y, 0.42);
      glow.scale.setScalar(1.5);
      housing.add(glow);
      if (withSpill) {
        // Coloured spill onto housing, visors and floor. No shadows: point-light cubemaps are costly.
        const light = new THREE.PointLight(color, 0, 5, 2);
        light.position.set(0, y, 0.75);
        housing.add(light);
        spill[i] = light;
      }
    });
    // Pedestrian signal, below the head.
    const crossing = new THREE.Group();
    crossing.name = 'Pedestrian crossing';
    // Mounted on the side of the post it faces, turned relative to the light's own facing.
    const signalTurn = signalFacing - facing;
    crossing.position.set(Math.sin(signalTurn) * 0.26, groundY + 1.9, Math.cos(signalTurn) * 0.26); // box back meets the post
    crossing.rotation.y = signalTurn;
    unit.add(crossing);
    addMesh(signalBoxGeometry, body, crossing);
    // Shallow hood, so it never hides the upper figure's head.
    addMesh(signalHoodGeometry, body, crossing).position.set(0, 0.4, 0.2);
    for (const [figureName, geometry, material, y] of [['Wait signal', standing, waitSignal, 0.18], ['Walk signal', walking, walkSignal, -0.18]]) {
      addMesh(lensGeometry, lensMaterial, crossing).position.set(0, y, 0.153);
      const figure = addMesh(geometry, material, crossing);
      figure.name = figureName;
      figure.position.set(0, y, 0.158);
      figure.castShadow = false;
    }
    return housing;
  };
  // One light per corner, between the corner and that corner's crosswalk. Each faces a
  // different approach (+z, -x, +x, -z), so every road into the intersection has a light
  // pointed at it. Each pedestrian signal faces its corner's crosswalk (east or west).
  // Every light sits on its corner's diagonal: the same inset from both curbs.
  const cornerInset = 1;
  const nearZ = curbFront - cornerInset, farZ = farCurb + cornerInset;
  const eastX = curbLeft + cornerInset, westX = sideStreetX - cornerInset;
  const toPlusZ = 0, toPlusX = Math.PI / 2, toMinusZ = Math.PI, toMinusX = -Math.PI / 2;
  buildLight('Traffic light A', eastX, nearZ, toPlusZ, toPlusX, true); // the main light
  buildLight('Traffic light B', westX, nearZ, toMinusX, toMinusX, false);
  buildLight('Traffic light D', eastX, farZ, toPlusX, toPlusX, false);
  const oppositeHousing = buildLight('Traffic light E', westX, farZ, toMinusZ, toMinusX, false); // carries the decal

  // A pigeon perched on top of the main light's housing (Designed, not audio-driven). Low-poly
  // primitives, forward = local +x so the default camera sees it side-on. It is parented to
  // light A's head. Its head bobs (see update()); reduced motion freezes the bob.
  const pigeon = new THREE.Group();
  pigeon.name = 'Pigeon';
  pigeon.position.set(0.05, housingBottom + 2.4 * HOUSING_SCALE, 0); // the housing's top
  pigeon.rotation.y = -40 * Math.PI / 180; // turned 40° to its right, a little towards the default camera
  heads[0].add(pigeon);
  const plumage = new THREE.MeshStandardMaterial({ color: '#7d8794', roughness: 0.8 });
  const wingGrey = new THREE.MeshStandardMaterial({ color: '#8f98a4', roughness: 0.8 });
  const neckSheen = new THREE.MeshStandardMaterial({ color: '#4f6f63', metalness: 0.4, roughness: 0.35 });
  const darkFeather = new THREE.MeshStandardMaterial({ color: '#33373d', roughness: 0.7 });
  const pigeonEye = new THREE.MeshStandardMaterial({ color: '#e0702a', roughness: 0.3 });
  const pigeonFeet = new THREE.MeshStandardMaterial({ color: '#c25a5a', roughness: 0.6 });
  const part = (geometry, material, [x, y, z], [sx, sy, sz] = [1, 1, 1], rotationZ = 0) => {
    const mesh = addMesh(geometry, material, pigeon);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.z = rotationZ;
    return mesh;
  };
  part(new THREE.SphereGeometry(0.2, 16, 12), plumage, [0, 0.25, 0], [1.5, 0.95, 0.85]); // body
  part(new THREE.SphereGeometry(0.13, 14, 10), neckSheen, [0.2, 0.36, 0]); // neck
  // Head, beak and eyes ride in their own group so the head can bob on the neck.
  const pigeonHead = new THREE.Group();
  pigeonHead.name = 'Pigeon head';
  pigeon.add(pigeonHead);
  pigeonHead.add(part(new THREE.SphereGeometry(0.1, 14, 10), plumage, [0.3, 0.5, 0])); // head
  pigeonHead.add(part(new THREE.ConeGeometry(0.025, 0.09, 8), darkFeather, [0.42, 0.49, 0], undefined, -Math.PI / 2)); // beak
  const eyeGeometry = new THREE.SphereGeometry(0.022, 8, 6);
  const wingGeometry = new THREE.SphereGeometry(0.2, 14, 10);
  const barGeometry = new THREE.BoxGeometry(0.04, 0.12, 0.02);
  const legGeometry = new THREE.CylinderGeometry(0.012, 0.012, 0.08, 6);
  const footGeometry = new THREE.BoxGeometry(0.1, 0.012, 0.03);
  for (const side of [-1, 1]) {
    pigeonHead.add(part(eyeGeometry, pigeonEye, [0.36, 0.53, side * 0.075]));
    part(wingGeometry, wingGrey, [-0.03, 0.3, side * 0.12], [1.3, 0.55, 0.3]); // folded wing
    part(barGeometry, darkFeather, [-0.08, 0.3, side * 0.18]); // the two dark wing bars
    part(barGeometry, darkFeather, [-0.17, 0.3, side * 0.17]);
    part(legGeometry, pigeonFeet, [0.02, 0.04, side * 0.06]);
    part(footGeometry, pigeonFeet, [0.04, 0.006, side * 0.06]);
  }
  part(new THREE.BoxGeometry(0.3, 0.04, 0.16), plumage, [-0.38, 0.25, 0], undefined, 0.2); // tail
  part(new THREE.BoxGeometry(0.08, 0.042, 0.162), darkFeather, [-0.5, 0.225, 0], undefined, 0.2); // dark tail tip

  // Very simple street (Designed backdrop, not audio-driven): asphalt, four sidewalk corners
  // with buildings, and zebra crossings. Flat greys so the coloured lamps stay the focus.
  const centreX = (curbLeft + sideStreetX) / 2, centreZ = (curbFront + farCurb) / 2; // intersection centre
  const street = new THREE.Group();
  street.name = 'Street corner';
  root.add(street);
  const asphalt = new THREE.MeshStandardMaterial({ color: '#262626', roughness: 0.95 });
  const paint = new THREE.MeshStandardMaterial({ color: '#f0f0f0', roughness: 0.7 });
  // Box spanning x0..x1, y0..y1, z0..z1 (world units) inside the street group.
  const block = (material, [x0, x1], [y0, y1], [z0, z1]) => {
    const mesh = addMesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material, street);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return mesh;
  };
  const floor = addMesh(new THREE.PlaneGeometry(200, 200), asphalt, street);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.castShadow = false;

  // Sidewalk paving: a 1×1-unit tile with darker joints, built from raw pixels (no canvas,
  // so it also works in Node tests). The material is white; the texture carries the grey.
  const tileSize = 32;
  const tilePixels = new Uint8Array(tileSize * tileSize * 4);
  for (let y = 0; y < tileSize; y++) {
    for (let x = 0; x < tileSize; x++) {
      const shade = x === 0 || y === 0 ? 96 : 132; // joint line on two edges = one line between tiles
      tilePixels.set([shade, shade, shade, 255], (y * tileSize + x) * 4);
    }
  }
  const tileTexture = new THREE.DataTexture(tilePixels, tileSize, tileSize);
  tileTexture.wrapS = tileTexture.wrapT = THREE.RepeatWrapping;
  tileTexture.colorSpace = THREE.SRGBColorSpace;
  tileTexture.magFilter = THREE.LinearFilter;
  tileTexture.minFilter = THREE.LinearMipmapLinearFilter;
  tileTexture.generateMipmaps = true;
  tileTexture.anisotropy = 4; // keeps the joints readable at grazing angles
  tileTexture.needsUpdate = true;
  const pavement = new THREE.MeshStandardMaterial({ color: '#ffffff', map: tileTexture, roughness: 0.9 });
  const curbStone = new THREE.MeshStandardMaterial({ color: '#a2a2a0', roughness: 0.8 });
  // World-space UVs (1 unit = 1 tile), so the paving lines up across slabs of any size.
  const worldUVs = (mesh) => {
    const { position, normal, uv } = mesh.geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      const x = position.getX(i) + mesh.position.x, y = position.getY(i) + mesh.position.y, z = position.getZ(i) + mesh.position.z;
      const top = Math.abs(normal.getY(i)) > 0.5, side = Math.abs(normal.getX(i)) > 0.5;
      uv.setXY(i, top ? x : side ? z : x, top ? z : y);
    }
  };

  // Building trim, a slightly different grey per building, and framed windows on every
  // street-facing wall. Windows are collected first, then drawn as two instanced meshes
  // (glass and frame), so hundreds of windows cost two draw calls.
  const baseBand = new THREE.MeshStandardMaterial({ color: '#3a3c3d', roughness: 0.9 });
  const cornice = new THREE.MeshStandardMaterial({ color: '#6c6b67', roughness: 0.8 });
  const windowSpots = []; // [x, y, z, turned, out, scaleX, scaleY, reach]: turned = wall faces ±x; out = normal sign;
  // reach = how far the wall's nearest end is from the intersection, along its street
  const doorSpots = []; // same layout; y is the door sill
  // Variance per building, cycled through lists of different lengths so combinations rarely repeat.
  const STOREYS = [4, 6, 3, 5, 2, 4, 6, 3, 5];
  const WINDOW_STYLES = [
    { w: 1, h: 1, step: 3.2 }, // standard 1.75 × 2.4
    { w: 1.8, h: 0.75, step: 4.6 }, // wide, low
    { w: 1, h: 1, step: 3.2 },
    { w: 0.7, h: 1.2, step: 2.4 }, // narrow, tall
  ];
  // Windows on a wall: `axis` is the wall's normal axis ('x' or 'z'), `at` its plane, `out`
  // the normal's sign, from..to its run along the other axis, all the way to the horizon.
  const addWindows = (axis, at, out, from, to, yBase, roof, { w, h, step }) => {
    // Scaled to the signal: its 2.4-unit housing is ~1 m, so a storey is 5 units, a window
    // 1.75 × 2.4 and a door 2.1 × 3.75. Columns are centred on the wall.
    const columns = Math.max(1, Math.floor((to - from - 2.4 * w) / step) + 1);
    const first = (from + to) / 2 - (columns - 1) * step / 2;
    const middle = axis === 'x' ? centreZ : centreX;
    const reach = from <= middle && middle <= to ? 0 : Math.min(Math.abs(from - middle), Math.abs(to - middle));
    for (let c = 0; c < columns; c++) {
      const s = first + c * step;
      for (let y = yBase + 6.6; y < roof - 1.6; y += 5) { // ground storey left for the door
        windowSpots.push(axis === 'x' ? [at + out * 0.035, y, s, true, out, w, h, reach] : [s, y, at + out * 0.035, false, out, w, h, reach]);
      }
    }
    // One door in the middle of the wall, standing proud of the base band (0.04).
    const s = (from + to) / 2;
    doorSpots.push(axis === 'x' ? [at + out * 0.05, yBase, s, true, out] : [s, yBase, at + out * 0.05, false, out]);
  };
  const wallMaterials = new Map(); // one shared material per shade
  let variant = 0;
  const building = (name, [x0, x1], [z0, z1], yBase, shade, walls, storeys = null) => {
    const v = variant++;
    const roof = yBase + (storeys ?? STOREYS[v % STOREYS.length]) * 5 + 0.6;
    if (!wallMaterials.has(shade)) wallMaterials.set(shade, new THREE.MeshStandardMaterial({ color: shade, roughness: 0.85 }));
    block(wallMaterials.get(shade), [x0, x1], [yBase, roof], [z0, z1]).name = name;
    // Darker base band and a roof cornice, each slightly proud of the wall so it reads as a ledge.
    block(baseBand, [x0 - 0.04, x1 + 0.04], [yBase, yBase + 1], [z0 - 0.04, z1 + 0.04]);
    block(cornice, [x0 - 0.15, x1 + 0.15], [roof - 0.25, roof + 0.05], [z0 - 0.15, z1 + 0.15]);
    // Every third building gets a rooftop structure (stair or plant room), set back from the edges.
    if (v % 3 === 1) {
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, hx = (x1 - x0) * 0.2, hz = (z1 - z0) * 0.2;
      block(baseBand, [mx - hx, mx + hx], [roof, roof + 2.5], [mz - hz, mz + hz]);
    }
    for (const wall of walls) addWindows(...wall, yBase, roof, WINDOW_STYLES[v % WINDOW_STYLES.length]);
  };

  // Every corner is the same: a paved slab (sidewalk) with curb stones along its two road
  // edges, and buildings set back 3 units from the side street and 3.6 from the main road.
  // The buildings stand in two rows (one along each street), 10 deep, split by 2.5-unit
  // alleys. Lengths and shades cycle through short lists so neighbours differ.
  const DEPTH = 10, ALLEY = 2.5;
  const LENGTHS = [11, 8, 14, 9, 12, 7];
  const SHADES = ['#555555', '#5e5a54', '#4f5459', '#59554f', '#535353', '#5b5b58'];
  let buildingCount = 0;
  const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
  // Calls place(name, range, shade) for each building from `start` towards `end` (dir ±1).
  const row = (name, start, dir, end, place) => {
    for (let s = start, i = 0; (end - s) * dir > 1; i++) {
      const length = Math.min(LENGTHS[(buildingCount + i) % LENGTHS.length], (end - s) * dir);
      place(`${name}${i + 1}`, span(s, s + dir * length), SHADES[buildingCount++ % SHADES.length]);
      s += dir * (length + ALLEY);
    }
  };
  const corner = (name, [x0, x1], [z0, z1], buildingX, buildingZ, merged = null) => {
    worldUVs(block(pavement, [x0, x1], [floorY, groundY], [z0, z1]));
    // Curb stones: 0.3 wide, a hair taller and wider than the slab so they read as stones.
    const roadX = Math.abs(x0 - centreX) < Math.abs(x1 - centreX) ? x0 : x1;
    const roadZ = Math.abs(z0 - centreZ) < Math.abs(z1 - centreZ) ? z0 : z1;
    const inX = roadX === x0 ? 1 : -1, inZ = roadZ === z0 ? 1 : -1;
    block(curbStone, [Math.min(roadX - inX * 0.01, roadX + inX * 0.3), Math.max(roadX - inX * 0.01, roadX + inX * 0.3)], [floorY, groundY + 0.015], [z0, z1]);
    block(curbStone, [x0, x1], [floorY, groundY + 0.02], [Math.min(roadZ - inZ * 0.01, roadZ + inZ * 0.3), Math.max(roadZ - inZ * 0.01, roadZ + inZ * 0.3)]);
    // Street-facing walls (they get windows) and the far ends of the building area.
    const wallX = inX > 0 ? buildingX[0] : buildingX[1], endX = inX > 0 ? buildingX[1] : buildingX[0];
    const wallZ = inZ > 0 ? buildingZ[0] : buildingZ[1], endZ = inZ > 0 ? buildingZ[1] : buildingZ[0];
    const deepX = span(wallX, wallX + inX * DEPTH), deepZ = span(wallZ, wallZ + inZ * DEPTH);
    // Optional merged corner: one big building [along main road, along side street] in place of
    // the corner building and its two neighbours, windows on both streets. Rows continue after it.
    let mainStart = wallX, sideStart = wallZ + inZ * (DEPTH + ALLEY);
    if (merged) {
      const xs = span(wallX, wallX + inX * merged[0]), zs = span(wallZ, wallZ + inZ * merged[1]);
      building(`${name} corner`, xs, zs, groundY, SHADES[buildingCount++ % SHADES.length], [
        ['z', wallZ, -inZ, ...xs],
        ['x', wallX, -inX, ...zs],
      ], 6); // roof at y ≈ 29, above the highest the orbit camera can go (≈ 22.6), so it never shows
      mainStart = wallX + inX * (merged[0] + ALLEY);
      sideStart = wallZ + inZ * (merged[1] + ALLEY);
    }
    // Row along the main road; its first building is the corner one, with windows on both streets.
    row(name, mainStart, inX, endX, (label, xs, shade) => building(label, xs, deepZ, groundY, shade, [
      ['z', wallZ, -inZ, ...xs],
      ...(xs.includes(wallX) ? [['x', wallX, -inX, ...deepZ]] : []),
    ]));
    // Row along the side street, starting one alley behind the corner building.
    row(name, sideStart, inZ, endZ, (label, zs, shade) => building(label, deepX, zs, groundY, shade, [
      ['x', wallX, -inX, ...zs],
    ]));
  };
  // A: behind the main light. B: across the side street. D, E: across the main road.
  // A's corner building (closest to the main light) is merged with its neighbours: the old
  // 11 + alley + 8 along the main road, and 10 + alley + 9.5 along the side street.
  corner('Building A', [curbLeft, edge], [far, curbFront], [curbLeft + walkSide, edge], [far, curbFront - walkFront], [21.5, 22]);
  corner('Building B', [-edge, sideStreetX], [far, curbFront], [-edge, sideStreetX - walkSide], [far, curbFront - walkFront]);
  corner('Building D', [curbLeft, edge], [farCurb, near], [curbLeft + walkSide, edge], [farCurb + walkFront, near]);
  corner('Building E', [-edge, sideStreetX], [farCurb, near], [-edge, sideStreetX - walkSide], [farCurb + walkFront, near]);

  // y rotation that turns local +z out of the wall; windows and their window boxes share it.
  const faceOut = (turned, out) => (turned ? out * Math.PI / 2 : (out > 0 ? 0 : Math.PI));
  const windowPose = new THREE.Object3D();
  // Sets every instance of a window or door mesh; `grow` scales each one around its own centre.
  const placeOpenings = (mesh, spots, depthOffset, grow = 1) => {
    spots.forEach(([x, y, z, turned, out, scaleX = 1, scaleY = 1], i) => {
      windowPose.position.set(x + (turned ? out * depthOffset : 0), y, z + (turned ? 0 : out * depthOffset));
      // One-sided planes facing out of the wall: from inside a building they are culled like the walls.
      windowPose.rotation.y = faceOut(turned, out);
      windowPose.scale.set(scaleX * grow, scaleY * grow, 1);
      windowPose.updateMatrix();
      mesh.setMatrixAt(i, windowPose.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  const instanced = (spots, geometry, material, depthOffset) => {
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    placeOpenings(mesh, spots, depthOffset);
    mesh.receiveShadow = true;
    street.add(mesh);
    return mesh;
  };
  const windowFrames = instanced(windowSpots, new THREE.PlaneGeometry(1.75, 2.4), new THREE.MeshStandardMaterial({ color: '#6f6f6c', roughness: 0.7 }), 0);
  windowFrames.name = 'Window frames';
  const windowGlass = instanced(windowSpots, new THREE.PlaneGeometry(1.45, 2.05), new THREE.MeshStandardMaterial({ color: '#1d242b', metalness: 0.6, roughness: 0.2 }), 0.012);
  windowGlass.name = 'Window glass';
  // Windows grow with the amber lamp (see update()).
  const setWindows = (grow) => {
    placeOpenings(windowFrames, windowSpots, 0, grow);
    placeOpenings(windowGlass, windowSpots, 0.012, grow);
  };
  let lastGrow = 1;
  // Doors: geometry shifted up so each spot's y is the sill (sidewalk level).
  instanced(doorSpots, new THREE.PlaneGeometry(2.1, 3.75).translate(0, 1.875, 0), new THREE.MeshStandardMaterial({ color: '#2f3133', roughness: 0.8 }), 0).name = 'Door frames';
  instanced(doorSpots, new THREE.PlaneGeometry(1.8, 3.6).translate(0, 1.8, 0), new THREE.MeshStandardMaterial({ color: '#5a3f2b', roughness: 0.6 }), 0.012).name = 'Doors';

  // Street lights along both sidewalks of both streets, every 18 units (sides staggered by 9),
  // starting past the crosswalks. Each is a post, an arm over the road, a head with a glowing
  // lens and a warm pool of light on the ground. All share matrices and are drawn as five
  // instanced meshes. The lens and pool pulse on detected beats (see update()).
  const LAMP_POST = 8.5;
  const streetLampSpots = []; // [x, z, rotation]: rotation turns the arm (local +x) towards the road
  for (const d of [12, 30, 48, 66]) {
    for (const sign of [-1, 1]) {
      streetLampSpots.push([centreX + sign * d, curbFront - 0.5, -Math.PI / 2]);
      streetLampSpots.push([centreX + sign * (d + 9), farCurb + 0.5, Math.PI / 2]);
      // Side street: the east side is the staggered one, so no lamp stands at the default camera.
      streetLampSpots.push([curbLeft + 0.5, centreZ + sign * (d + 9), Math.PI]);
      streetLampSpots.push([sideStreetX - 0.5, centreZ + sign * d, 0]);
    }
  }
  const streetLampLens = new THREE.MeshStandardMaterial({ color: '#fff1d6', emissive: '#ffcf8a', emissiveIntensity: 1.4 });
  // Broad, soft pool: alpha (1 - r²)² stays bright over a wide centre and fades gently at the
  // rim, unlike the peaked halo texture the signals use.
  const poolTexture = radialTexture((r) => Math.max(0, 1 - r * r) ** 2);
  const streetLampPool = new THREE.MeshBasicMaterial({
    map: poolTexture, color: '#ffc477', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.28,
  });
  // Street lights bend with the green lamp (see update()): the base stays planted and each
  // vertex moves towards the road (local +x) by bend × y² / (2 × post height), a cantilever
  // curve whose tip angle is `bend`. Arm, head and lens ride along with the top. Done in the
  // vertex shader (shared uniform), so the instance matrices never change; only the ground pool
  // slides, by the head's offset (bend × height / 2). The traffic lights keep the unbent `pole`.
  const streetBend = { value: 0 };
  const bendable = (material) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.streetBend = streetBend;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float streetBend;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed.x += streetBend * transformed.y * transformed.y / ${(2 * LAMP_POST).toFixed(1)};`);
    };
    material.customProgramCacheKey = () => 'street-light-bend';
    material.userData.bend = streetBend; // read by the unit tests
    return material;
  };
  const streetPole = bendable(pole.clone());
  bendable(streetLampLens);
  const streetLampPose = new THREE.Object3D();
  const streetLampMeshes = []; // [mesh, isPool]
  const placeStreetLamps = (poolShift) => {
    for (const [mesh, isPool] of streetLampMeshes) {
      if (!isPool && mesh.userData.placed) continue; // bent in the shader, so placed once
      streetLampSpots.forEach(([x, z, rotation], i) => {
        streetLampPose.position.set(x, groundY, z);
        streetLampPose.rotation.set(0, rotation, 0);
        if (isPool) streetLampPose.translateX(poolShift);
        streetLampPose.updateMatrix();
        mesh.setMatrixAt(i, streetLampPose.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.placed = true;
    }
  };
  const setStreetLamps = (bend) => {
    streetBend.value = bend;
    placeStreetLamps(bend * LAMP_POST / 2);
  };
  const streetLampPart = (name, geometry, material, shadows = true, isPool = false) => {
    const mesh = new THREE.InstancedMesh(geometry, material, streetLampSpots.length);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.frustumCulled = false; // the shader moves vertices the bounds do not know about
    street.add(mesh);
    streetLampMeshes.push([mesh, isPool]);
  };
  // 12 height segments so the post can curve.
  streetLampPart('Street light posts', new THREE.CylinderGeometry(0.09, 0.12, LAMP_POST, 8, 12).translate(0, LAMP_POST / 2, 0), streetPole);
  streetLampPart('Street light arms', new THREE.BoxGeometry(1.8, 0.08, 0.08).translate(0.9, LAMP_POST - 0.1, 0), streetPole);
  streetLampPart('Street light heads', new THREE.BoxGeometry(0.9, 0.16, 0.4).translate(1.7, LAMP_POST - 0.2, 0), streetPole);
  streetLampPart('Street light lenses', new THREE.BoxGeometry(0.7, 0.04, 0.3).translate(1.7, LAMP_POST - 0.3, 0), streetLampLens, false);
  streetLampPart('Street light pools', new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2).translate(1.7, 0.03, 0), streetLampPool, false, true);
  setStreetLamps(0);
  let lastBend = 0;

  // Trees on every sidewalk, about 1.8 in from the curb, in the gaps between that side's street
  // lights (the same offsets as the lamps across the street), so lamps and trees alternate.
  // Each stands in a 2 × 2 planter centred on a paving-tile corner, so the planter's edges sit
  // on the tile joints (tiles are 1 × 1 in world space). Trunk, two canopy blobs, planter rim
  // and soil are five instanced meshes. Size and turn cycle per tree; planters stay square.
  const treeSpots = []; // [x, z], snapped to the paving grid
  const onGrid = (x, z) => treeSpots.push([Math.round(x), Math.round(z)]);
  for (const d of [12, 30, 48, 66]) {
    for (const sign of [-1, 1]) {
      onGrid(centreX + sign * (d + 9), curbFront - 1.8);
      onGrid(centreX + sign * d, farCurb + 1.8);
      onGrid(curbLeft + 1.8, centreZ + sign * d);
      onGrid(sideStreetX - 1.8, centreZ + sign * (d + 9));
    }
  }
  const TREE_SCALES = [1, 0.85, 1.15, 0.95, 1.05];
  const treePose = new THREE.Object3D();
  const treePart = (name, geometry, material, { shadows = true, planter = false } = {}) => {
    const mesh = new THREE.InstancedMesh(geometry, material, treeSpots.length);
    treeSpots.forEach(([x, z], i) => {
      treePose.position.set(x, groundY, z);
      treePose.rotation.y = planter ? 0 : i * 1.7; // planters stay aligned with the grid
      treePose.scale.setScalar(planter ? 1 : TREE_SCALES[i % TREE_SCALES.length]);
      treePose.updateMatrix();
      mesh.setMatrixAt(i, treePose.matrix);
    });
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = shadows;
    street.add(mesh);
  };
  // Texture by geometry: every vertex is nudged in or out by a hash of its position (shared
  // corners move together, so no cracks) and every face gets its own shade between two colours.
  const hash = (a, b, c) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };
  const facetted = (geometry, lumpiness, dark, light) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const position = flat.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      const k = 1 + (hash(Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000)) - 0.5) * lumpiness;
      position.setXYZ(i, x * k, y * k, z * k);
    }
    const from = new THREE.Color(dark), to = new THREE.Color(light), shade = new THREE.Color();
    const colors = new Float32Array(position.count * 3);
    for (let face = 0; face < position.count / 3; face++) {
      shade.lerpColors(from, to, hash(face, 7, 3));
      for (let v = 0; v < 3; v++) colors.set([shade.r, shade.g, shade.b], (face * 3 + v) * 3);
    }
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    flat.computeVertexNormals();
    return flat;
  };
  const leaves = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  treePart('Tree trunks', facetted(new THREE.CylinderGeometry(0.15, 0.22, 3.2, 7, 3), 0.25, '#3a2c20', '#5c4835').translate(0, 1.6, 0), bark);
  // Canopies breathe with the bass band (see update()). Their geometry is centred on the origin;
  // each instance matrix is tree base × lift to the canopy centre × breath scale × blob offset,
  // so the leaves swell around their own centre while trunks and planters stay put.
  const CANOPY_CENTRE = 4.4;
  const treeBases = treeSpots.map(([x, z], i) => {
    treePose.position.set(x, groundY, z);
    treePose.rotation.y = i * 1.7;
    treePose.scale.setScalar(TREE_SCALES[i % TREE_SCALES.length]);
    treePose.updateMatrix();
    return treePose.matrix.clone();
  });
  const canopyMeshes = []; // [mesh, offset from the canopy centre]
  const canopyStep = new THREE.Matrix4(), canopyMatrix = new THREE.Matrix4();
  const setCanopies = (breath) => {
    for (const [mesh, [ox, oy, oz]] of canopyMeshes) {
      treeBases.forEach((base, i) => {
        canopyMatrix.copy(base)
          .multiply(canopyStep.makeTranslation(0, CANOPY_CENTRE, 0))
          .multiply(canopyStep.makeScale(breath, breath, breath))
          .multiply(canopyStep.makeTranslation(ox, oy, oz));
        mesh.setMatrixAt(i, canopyMatrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  const canopy = (name, geometry, offset) => {
    const mesh = new THREE.InstancedMesh(geometry, leaves, treeSpots.length);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // instances move every frame; the street-wide bounds would go stale
    street.add(mesh);
    canopyMeshes.push([mesh, offset]);
  };
  // Green: deep leaf green in the shadowed faces to a fresh mid green on the lit ones; the tops a touch brighter.
  canopy('Tree canopies', facetted(new THREE.IcosahedronGeometry(1.7, 2), 0.28, '#2b4a22', '#5f8f3f').scale(1, 1.1, 1), [0, 0, 0]);
  canopy('Tree canopy tops', facetted(new THREE.IcosahedronGeometry(1.1, 1), 0.3, '#335a27', '#6fa048'), [0.5, 5.6 - CANOPY_CENTRE, 0.3]);
  setCanopies(1);
  let lastBreath = 1;
  treePart('Tree planters', new THREE.BoxGeometry(2, 0.1, 2).translate(0, 0.05, 0), curbStone, { planter: true });
  treePart('Tree soil', new THREE.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2).translate(0, 0.102, 0), new THREE.MeshStandardMaterial({ color: '#2a2620', roughness: 1 }), { shadows: false, planter: true });

  // Potted plants: a terracotta window box with a lumpy row of leaves under one window in three,
  // about half of them with red flowers. The box hangs from the bottom of the frame (1.2 ×
  // scaleY × grow below the window centre), so it drops as the window grows with the amber lamp
  // and the two never overlap; it stands 0.01 off the wall, out in front of frame and glass, and
  // stays narrower than the frame.
  const picked = (i, salt, percent) => (Math.imul(i + salt, 2654435761) >>> 0) % 100 < percent;
  const PLANT_REACH = 30; // buildings starting further down the street than this (into the fog) get none
  const plantSpots = windowSpots.filter((spot, i) => spot[7] < PLANT_REACH && picked(i, 1, 33));
  const flowerSpots = plantSpots.filter((_, i) => picked(i, 7, 50));
  const plantPose = new THREE.Object3D();
  const plantMeshes = []; // [mesh, spots]
  const setPlants = (grow) => {
    for (const [mesh, spots] of plantMeshes) {
      spots.forEach(([x, y, z, turned, out, scaleX = 1, scaleY = 1], i) => {
        plantPose.position.set(x, y - 1.2 * scaleY * grow, z);
        plantPose.rotation.y = faceOut(turned, out);
        plantPose.scale.set(scaleX, 1, 1);
        plantPose.updateMatrix();
        mesh.setMatrixAt(i, plantPose.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  // Window plants are only drawn from the street side of their wall, like the one-sided windows:
  // when the camera is behind the wall plane (inside the building), the vertex shader collapses
  // every vertex of that instance to one point, so nothing is rasterised. Instance local +z is
  // out of the wall and the instance origin sits on it.
  const WALL_SIDE_CHECK = `#include <begin_vertex>
#ifdef USE_INSTANCING
  mat4 plantWorld = modelMatrix * instanceMatrix;
  if (dot(cameraPosition - plantWorld[3].xyz, plantWorld[2].xyz) < 0.0) transformed = vec3(0.0);
#endif`;
  const streetSideOnly = (material) => {
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', WALL_SIDE_CHECK);
    };
    material.customProgramCacheKey = () => 'street-side-only';
    return material;
  };
  const plantPart = (name, geometry, material, spots = plantSpots) => {
    streetSideOnly(material);
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    mesh.name = name;
    mesh.receiveShadow = true; // small and many: no shadow casting
    mesh.frustumCulled = false; // instances move with the windows
    street.add(mesh);
    plantMeshes.push([mesh, spots]);
  };
  // Geometry origin = frame bottom centre on the wall; the box top sits flush with it.
  plantPart('Window boxes', new THREE.BoxGeometry(1.4, 0.3, 0.34).translate(0, -0.15, 0.18), new THREE.MeshStandardMaterial({ color: '#8a4a2e', roughness: 0.85 }));
  plantPart('Window plants', facetted(new THREE.IcosahedronGeometry(0.5, 1), 0.35, '#2b4a22', '#5f8f3f').scale(1.25, 0.6, 0.3).translate(0, 0.2, 0.2), leaves.clone()); // green, like the trees; own copy: the trees keep the plain shader
  // Red flowers: five small blooms along the top front of the leaves, merged into one geometry.
  const blooms = [[-0.45, 0.38, 0.3], [-0.2, 0.46, 0.26], [0.05, 0.4, 0.32], [0.28, 0.47, 0.25], [0.48, 0.36, 0.29]]
    .map(([x, y, z], i) => facetted(new THREE.IcosahedronGeometry(0.075 + 0.015 * (i % 2), 0), 0.3, '#9e1b1b', '#e0352b').translate(x, y, z));
  const flowerGeometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = blooms.map((bloom) => bloom.attributes[name].array);
    const merged = new Float32Array(arrays.reduce((sum, array) => sum + array.length, 0));
    arrays.reduce((offset, array) => { merged.set(array, offset); return offset + array.length; }, 0);
    flowerGeometry.setAttribute(name, new THREE.BufferAttribute(merged, 3));
  }
  blooms.forEach((bloom) => bloom.dispose());
  plantPart('Window flowers', flowerGeometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true }), flowerSpots);
  setPlants(1);

  // A bench in front of the main-road wall of the corner building nearest the main light, just past
  // its corner, facing the street (local +z). Sized like the doors (~1.8 units per metre): 2.9
  // long, seat at 0.8, back up to 1.5. Wooden slats on two dark metal side frames.
  const bench = new THREE.Group();
  bench.name = 'Bench';
  bench.position.set(curbLeft + walkSide + 0.55 + 1.45, groundY, curbFront - walkFront + 1.1); // back ~0.6 off the wall
  street.add(bench);
  const benchWood = new THREE.MeshStandardMaterial({ color: '#7a5a3c', roughness: 0.75 });
  const benchMetal = new THREE.MeshStandardMaterial({ color: '#2b2f31', metalness: 0.6, roughness: 0.45 });
  const benchPart = (geometry, material, x, y, z, tilt = 0) => {
    const mesh = addMesh(geometry, material, bench);
    mesh.position.set(x, y, z);
    mesh.rotation.x = tilt;
  };
  const seatSlat = new THREE.BoxGeometry(2.9, 0.06, 0.24);
  for (const z of [-0.28, 0, 0.28]) benchPart(seatSlat, benchWood, 0, 0.8, z);
  const backSlat = new THREE.BoxGeometry(2.9, 0.2, 0.05);
  for (const y of [1.1, 1.36]) benchPart(backSlat, benchWood, 0, y, -0.42 - (y - 1.1) * 0.15, -0.15); // leaning back
  const sideFrame = new THREE.BoxGeometry(0.08, 0.77, 0.8);
  const backPost = new THREE.BoxGeometry(0.08, 0.75, 0.06);
  for (const x of [-1.25, 1.25]) {
    benchPart(sideFrame, benchMetal, x, 0.385, 0);
    benchPart(backPost, benchMetal, x, 1.15, -0.45, -0.15);
  }

  // Decal: the stickers image (options.decalUrl, an SVG) on the back of the housing of light E,
  // diagonally opposite the main light, facing away from its lamps (world +z). The camera orbits
  // light A, so it rarely sees this face: the sticker is found by looking from behind light E. In
  // housing units (drawn at HOUSING_SCALE) it is 0.9 tall, centred across the box with its bottom
  // 0.17 above the box bottom (y −1.2), 0.01 off its back face (z −0.3); the width follows the
  // image's proportions and must stay inside the box's 0.95. The SVG is drawn once onto a canvas (1024 on its longer
  // side); the plane stays hidden until it has loaded, and without a URL (unit tests, Node) it
  // never loads.
  const DECAL_SIZE = 0.9, DECAL_PIXELS = 1024;
  const decalMaterial = new THREE.MeshStandardMaterial({
    transparent: true, roughness: 0.85,
    emissive: '#ffffff', emissiveIntensity: 0.12, // painted, but readable at night
  });
  const decal = addMesh(new THREE.PlaneGeometry(DECAL_SIZE, DECAL_SIZE), decalMaterial, oppositeHousing);
  decal.name = 'Sticker decal';
  decal.castShadow = false;
  decal.position.set(0, -1.2 + 0.17 + DECAL_SIZE / 2, -0.31);
  decal.rotation.y = Math.PI; // faces the housing's back (one-sided, like the windows)
  decal.visible = false;
  let decalTexture = null;
  if (options.decalUrl && typeof Image !== 'undefined') {
    const image = new Image();
    image.onload = () => {
      if (disposed) return;
      const canvas = document.createElement('canvas');
      // Keep the image's own proportions: the longer side gets DECAL_PIXELS, and the plane keeps
      // its DECAL_SIZE height and narrows (or widens) to match.
      const aspect = image.naturalWidth / image.naturalHeight || 1;
      canvas.width = Math.round(DECAL_PIXELS * Math.min(1, aspect));
      canvas.height = Math.round(DECAL_PIXELS * Math.min(1, 1 / aspect));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      decal.scale.x = aspect;
      decalTexture = new THREE.CanvasTexture(canvas);
      decalTexture.colorSpace = THREE.SRGBColorSpace;
      decalTexture.anisotropy = 4; // often seen at a slant
      decalMaterial.map = decalMaterial.emissiveMap = decalTexture;
      decalMaterial.needsUpdate = true;
      decal.visible = true;
    };
    image.onerror = () => console.warn(`Decal could not be loaded: ${options.decalUrl}`);
    image.src = options.decalUrl;
  }
  let streetPulse = 0, lastStreetBeat = -Infinity;
  let bobStart = -Infinity; // track time the pigeon's current half-time head bob began
  const STREET_BEAT_MIN_INTERVAL = 0.34; // same cap as the crossing: under 3 flashes per second (WCAG 2.3.1)

  // Zebra crossings on all four legs of the intersection: stripes run with the traffic,
  // stepped across the road, set back from the intersection by zebraGap.
  const stripe = (geometry, x, z) => {
    const mesh = addMesh(geometry, paint, street);
    mesh.position.set(x, floorY + 0.005, z);
    mesh.castShadow = false;
  };
  const sideStripe = new THREE.BoxGeometry(0.42, 0.01, 2.4); // over the side street
  for (const z of [curbFront - walkFront / 2 - zebraGap, farCurb + walkFront / 2 + zebraGap]) {
    for (let x = curbLeft - 0.45; x > sideStreetX + 0.2; x -= 0.84) stripe(sideStripe, x, z);
  }
  const mainStripe = new THREE.BoxGeometry(2.4, 0.01, 0.42); // over the main road
  for (const x of [curbLeft + walkSide / 2 + zebraGap, sideStreetX - walkSide / 2 - zebraGap]) {
    for (let z = curbFront + 0.45; z < farCurb - 0.2; z += 0.84) stripe(mainStripe, x, z);
  }
  // Road markings: a dashed centre line down both streets and a stop line before each crosswalk,
  // across the inbound half (right-hand traffic). One instanced mesh: a unit box scaled per mark.
  const marks = []; // [x, z, size along x, size along z]
  const stopEast = curbLeft + walkSide / 2 + zebraGap + 2, stopWest = sideStreetX - walkSide / 2 - zebraGap - 2;
  const stopSouth = curbFront - walkFront / 2 - zebraGap - 2, stopNorth = farCurb + walkFront / 2 + zebraGap + 2;
  marks.push([stopEast, (curbFront + centreZ) / 2, 0.4, centreZ - curbFront]); // traffic heading −x
  marks.push([stopWest, (centreZ + farCurb) / 2, 0.4, farCurb - centreZ]); // heading +x
  marks.push([(sideStreetX + centreX) / 2, stopSouth, centreX - sideStreetX, 0.4]); // heading +z
  marks.push([(centreX + curbLeft) / 2, stopNorth, curbLeft - centreX, 0.4]); // heading −z
  for (let s = 1.5; s < 80; s += 4) { // 2-unit dashes with 2-unit gaps, from just past each stop line
    marks.push([stopEast + s + 1, centreZ, 2, 0.15], [stopWest - s - 1, centreZ, 2, 0.15]);
    marks.push([centreX, stopSouth - s - 1, 0.15, 2], [centreX, stopNorth + s + 1, 0.15, 2]);
  }
  const markPose = new THREE.Object3D();
  const markings = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.01, 1), paint, marks.length);
  marks.forEach(([x, z, sizeX, sizeZ], i) => {
    markPose.position.set(x, floorY + 0.005, z);
    markPose.scale.set(sizeX, 1, sizeZ);
    markPose.updateMatrix();
    markings.setMatrixAt(i, markPose.matrix);
  });
  markings.name = 'Road markings';
  markings.receiveShadow = true;
  street.add(markings);
  root.add(new THREE.HemisphereLight('#f2f4f4', '#3a3a3a', 0.5));
  // Sun: high and steep, so the tall buildings do not shade the whole intersection; 40 up keeps
  // even the 6-storey corner building (roof ≈ 29) in front of the shadow camera. The shadow area
  // (80 × 80) covers every building in view. Shadows are deliberately soft and light: the host
  // copy renders VSM shadow maps, blurred by `radius`, at 70% strength.
  const key = new THREE.DirectionalLight('#fff1d6', 0.8);
  key.position.set(centreX + 8, 40, centreZ + 10);
  key.target.position.set(centreX, 0, centreZ);
  root.add(key.target);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); // soft shadows need no fine detail
  key.shadow.camera.left = key.shadow.camera.bottom = -40;
  key.shadow.camera.right = key.shadow.camera.top = 40;
  key.shadow.camera.far = 120;
  key.shadow.camera.updateProjectionMatrix(); // bounds only take effect after this
  key.shadow.radius = 12;
  key.shadow.blurSamples = 16;
  key.shadow.intensity = 0.7;
  key.shadow.bias = -0.0005;
  root.add(key);
  // Weak fill from the far side so walls facing away from the sun are not pure black.
  const fill = new THREE.DirectionalLight('#dfe6e6', 0.25);
  fill.position.set(-3, 5, -4);
  root.add(fill);

  let disposed = false;
  return {
    update({ values, time = 0, delta = 0, reducedMotion: still }) {
      if (disposed) return;
      const mask = Math.round(values.lamps ?? 0); // 1 red · 2 amber · 4 green, combined
      // Colour always follows sound, even with reduced motion: only spatial change freezes.
      // Brightness follows each lamp's own tone strength: values.levels is that band against its
      // recent peak (Rust follow_peak / relative_level, 0..1). A lit lamp's emissive runs from 0.35
      // for a weak tone to 1.6 at its peak, its halo from 0.2 to 1; the 1.5 power makes the
      // dimming visible sooner.
      lampMaterials.forEach((material, i) => {
        const on = (mask & (1 << i)) !== 0;
        const strength = Math.min(1, Math.max(0, values.levels?.[i] ?? 0)) ** 1.5;
        // Emissive stays ≤ 1.6 so the lamp keeps its colour; the halo carries the extra brightness.
        material.emissiveIntensity = on ? 0.35 + strength * 1.25 : OFF_GLOW;
        glowStrength[i] = on ? 0.2 + strength * 0.8 : 0;
        spill[i].intensity = on ? 0.5 + strength * 9 : 0;
      });
      // Pedestrian signals: the host flips values.walk on detected beats. Light only, so they keep
      // working under reduced motion; the host caps flips below 3/s.
      waitSignal.emissiveIntensity = values.walk ? OFF_GLOW : 1.8;
      walkSignal.emissiveIntensity = values.walk ? 1.8 : OFF_GLOW;
      // Street lights flare on each detected beat and fade over ~0.2 s. Light only, so they keep
      // working under reduced motion. A seek can move time backwards, which also re-arms the pulse.
      const sinceBeat = time - lastStreetBeat;
      if (features.beatPulse === 1 && (sinceBeat >= STREET_BEAT_MIN_INTERVAL || sinceBeat < 0)) { streetPulse = 1; lastStreetBeat = time; }
      streetPulse *= Math.exp(-Math.max(0, delta) / 0.2);
      // High resting level and a modest flare (about 1.9×), so a beat brightens the street
      // rather than flashing it.
      streetLampLens.emissiveIntensity = 1.4 + streetPulse * 1.2;
      streetLampPool.opacity = 0.28 + streetPulse * 0.17;
      // Pigeon head bob in half time: one forward-and-back (with a slight dip) every two beats.
      // The length comes from the tracked tempo; a new bob starts on the first onset after the
      // previous one is 90% done, so extra onsets in between do not double it. No beats, no bob.
      // Motion, so it freezes under reduced motion. The traffic lights themselves no longer sway.
      const bobPeriod = 2 * 60 / (features.bpm > 0 ? features.bpm : 120);
      const sinceBob = time - bobStart;
      if (features.beatPulse === 1 && (sinceBob >= bobPeriod * 0.9 || sinceBob < 0)) bobStart = time;
      const bobPhase = (time - bobStart) / bobPeriod;
      const bob = still || bobPhase < 0 || bobPhase >= 1 ? 0 : Math.sin(bobPhase * 2 * Math.PI);
      pigeonHead.position.set(bob * 0.035, -Math.abs(bob) * 0.012, 0);
      // Tree canopies breathe with the bass band, the same band (and the same level) that drives
      // the red lamp: values.levels[0] is bass against its recent peak. Up to 15% larger at the
      // peak. A size change is motion, so reduced motion holds them at rest.
      const bassLevel = Math.min(1, Math.max(0, values.levels?.[0] ?? 0));
      const breath = still ? 1 : 1 + 0.15 * bassLevel ** 1.5;
      if (breath !== lastBreath) { setCanopies(breath); lastBreath = breath; }
      // Street lights bend towards the road with the green lamp (the high band): lit, they curve
      // in proportion to its brightness (tip angle up to ~8.6° at the peak); dim or off, they
      // straighten.
      // Motion, so reduced motion keeps them straight.
      const greenOn = (mask & 4) !== 0;
      const greenStrength = Math.min(1, Math.max(0, values.levels?.[2] ?? 0)) ** 1.5;
      const bend = still || !greenOn ? 0 : 0.15 * greenStrength;
      if (bend !== lastBend) { setStreetLamps(bend); lastBend = bend; }
      // Windows expand and contract with the amber lamp (the mid band): lit, every window grows
      // around its own centre in proportion to its brightness (up to 20% at the peak); dim or
      // off, they shrink back. Motion, so reduced motion holds them at normal size.
      const amberOn = (mask & 2) !== 0;
      const amberStrength = Math.min(1, Math.max(0, values.levels?.[1] ?? 0)) ** 1.5;
      const grow = still || !amberOn ? 1 : 1 + 0.2 * amberStrength;
      if (grow !== lastGrow) { setWindows(grow); setPlants(grow); lastGrow = grow; }
    },
    resize() {}, // host contract; nothing here depends on the viewport size
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      const geometries = new Set();
      const materials = new Set();
      root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach((m) => materials.add(m));
        object.shadow?.map?.dispose();
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      glowTexture.dispose(); // textures are not reached by the geometry/material sweep
      tileTexture.dispose();
      poolTexture.dispose();
      decalTexture?.dispose(); // made once the decal image has loaded
      root.clear();
    },
  };
}
