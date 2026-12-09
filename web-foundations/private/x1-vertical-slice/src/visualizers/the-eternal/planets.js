// Planetas de la criatura (A3, decisiones 59 y 60). En el GLB, los 7 planetas que orbitan su cabeza NO son
// objetos sueltos: son islas de triángulos (153 vértices cada una) dentro de la malla con skin `Object_168`,
// pegadas a los huesos de la cabeza. Para poder lanzarlos, al cargar el modelo:
//   1. se buscan las islas esféricas de esa malla;
//   2. cada una pasa a ser una malla propia, hija de su hueso dominante, EXACTAMENTE donde la dibujaba el skin
//      (se usa la misma cuenta que three.js: getVertexPosition aplica los huesos);
//   3. el cuerpo pierde esos triángulos (y nada más).
// Así siguen a la cabeza igual que antes, y el contraataque puede soltarlos y devolverlos a su sitio.
//
// extractPlanets(THREE, model) → [{ mesh, bone, home: { position, quaternion }, radius, drift(out) }]
// drift(): distancia (mundo) entre el centro del planeta y donde el skin pondría sus vértices originales ahora
// mismo (el cuerpo conserva esos vértices, solo pierde sus triángulos). Diagnóstico: debe ser ~0 en reposo.

/** Una isla es un planeta si es redonda: caja casi cúbica, todos sus vértices a casi la misma distancia del
 * centro y suficientes vértices (un cubo de 24 vértices también es "redondo" por su caja). */
const MIN_VERTICES = 40;
const MIN_ROUNDNESS = 0.8; // lado menor / lado mayor de su caja
const MAX_RADIAL_SPREAD = 1.2; // distancia máxima / mínima al centro

export function extractPlanets(THREE, model, { meshName = /^Object_?168/ } = {}) {
  let skinned = null;
  model.traverse((o) => { if (!skinned && o.isSkinnedMesh && meshName.test(o.name)) skinned = o; });
  if (!skinned) return [];
  // Matrices al día ANTES de medir (medido: con matrices viejas los planetas se desplazaban ~0,4):
  //  1. los padres: al cargar, el grupo de la criatura ya está escalado y colocado pero sin recalcular;
  //  2. los hijos con updateMatrixWorld: es ahí donde SkinnedMesh recalcula su bindMatrixInverse
  //     (updateWorldMatrix no lo hace).
  model.updateWorldMatrix(true, false);
  model.updateMatrixWorld(true);

  const geometry = skinned.geometry;
  const position = geometry.attributes.position;
  const index = geometry.index ?? new THREE.BufferAttribute(Uint32Array.from({ length: position.count }, (_, i) => i), 1);
  const islands = findIslands(position, index);

  const planets = [];
  const planetTriangles = new Set();
  const world = new THREE.Vector3();
  for (const island of islands) {
    if (!isSphere(THREE, position, island.vertices)) continue;
    const bone = dominantBone(skinned, island.vertices);
    if (!bone) continue;
    // Posiciones en el mundo tal y como las dibuja el skin ahora mismo, pasadas a coordenadas del hueso.
    const remap = new Map();
    const local = [];
    const uvs = [];
    const uv = geometry.attributes.uv;
    bone.updateWorldMatrix(true, false);
    for (const v of island.vertices) {
      remap.set(v, local.length / 3);
      skinned.getVertexPosition(v, world);
      skinned.localToWorld(world);
      bone.worldToLocal(world);
      local.push(world.x, world.y, world.z);
      if (uv) uvs.push(uv.getX(v), uv.getY(v));
    }
    const triangles = [];
    for (const t of island.triangles) {
      planetTriangles.add(t);
      triangles.push(remap.get(index.getX(t * 3)), remap.get(index.getX(t * 3 + 1)), remap.get(index.getX(t * 3 + 2)));
    }
    const planetGeometry = new THREE.BufferGeometry();
    planetGeometry.setAttribute('position', new THREE.Float32BufferAttribute(local, 3));
    if (uv) planetGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    planetGeometry.setIndex(triangles);
    // Centrado en su propio centro: la posición de la malla ES el centro del planeta (para volar e impactar).
    planetGeometry.computeBoundingBox();
    const center = planetGeometry.boundingBox.getCenter(new THREE.Vector3());
    planetGeometry.translate(-center.x, -center.y, -center.z);
    planetGeometry.computeVertexNormals();
    planetGeometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(planetGeometry, skinned.material);
    mesh.name = `planet-${planets.length}`;
    mesh.position.copy(center);
    mesh.frustumCulled = false;
    bone.add(mesh);
    mesh.updateWorldMatrix(true, false);
    const scale = mesh.getWorldScale(new THREE.Vector3());
    const sources = island.vertices;
    const probe = new THREE.Vector3();
    const sum = new THREE.Vector3();
    planets.push({
      mesh,
      bone,
      drift() {
        sum.set(0, 0, 0);
        for (const v of sources) { skinned.getVertexPosition(v, probe); sum.add(skinned.localToWorld(probe)); }
        sum.divideScalar(sources.length);
        return mesh.getWorldPosition(probe).distanceTo(sum);
      },
      home: { position: mesh.position.clone(), quaternion: mesh.quaternion.clone() },
      radius: planetGeometry.boundingSphere.radius * Math.max(scale.x, scale.y, scale.z),
    });
  }

  // El cuerpo se queda con todos sus triángulos menos los de los planetas.
  if (planetTriangles.size) {
    const kept = [];
    for (let t = 0; t < index.count / 3; t++) {
      if (!planetTriangles.has(t)) kept.push(index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2));
    }
    geometry.setIndex(kept);
  }
  return planets;
}

/** Islas: vértices unidos por triángulos y, además, soldados si comparten posición (costuras de UV). */
function findIslands(position, index) {
  const n = position.count;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  const triangleCount = index.count / 3;
  for (let t = 0; t < triangleCount; t++) { join(index.getX(t * 3), index.getX(t * 3 + 1)); join(index.getX(t * 3), index.getX(t * 3 + 2)); }
  const seen = new Map();
  for (let v = 0; v < n; v++) {
    const key = `${position.getX(v).toFixed(5)},${position.getY(v).toFixed(5)},${position.getZ(v).toFixed(5)}`;
    if (seen.has(key)) join(v, seen.get(key)); else seen.set(key, v);
  }
  const islands = new Map();
  const island = (root) => { if (!islands.has(root)) islands.set(root, { vertices: new Set(), triangles: [] }); return islands.get(root); };
  for (let t = 0; t < triangleCount; t++) island(find(index.getX(t * 3))).triangles.push(t);
  for (const [root, data] of islands) {
    for (const t of data.triangles) for (let k = 0; k < 3; k++) data.vertices.add(index.getX(t * 3 + k));
    data.vertices = [...data.vertices];
    islands.set(root, data);
  }
  return [...islands.values()];
}

function isSphere(THREE, position, vertices) {
  if (vertices.length < MIN_VERTICES) return false;
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const v of vertices) box.expandByPoint(p.fromBufferAttribute(position, v));
  const size = box.getSize(new THREE.Vector3());
  if (Math.min(size.x, size.y, size.z) / Math.max(size.x, size.y, size.z) < MIN_ROUNDNESS) return false;
  const center = box.getCenter(new THREE.Vector3());
  let near = Infinity, far = 0;
  for (const v of vertices) { const d = p.fromBufferAttribute(position, v).distanceTo(center); near = Math.min(near, d); far = Math.max(far, d); }
  return near > 0 && far / near < MAX_RADIAL_SPREAD;
}

/** El hueso con más peso total en la isla (los planetas del GLB van rígidos con la cabeza). */
function dominantBone(skinned, vertices) {
  const totals = new Map();
  const { skinIndex, skinWeight } = skinned.geometry.attributes;
  for (const v of vertices) {
    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(v, k);
      if (weight > 0) { const bone = skinIndex.getComponent(v, k); totals.set(bone, (totals.get(bone) ?? 0) + weight); }
    }
  }
  let best = null, bestWeight = 0;
  for (const [bone, weight] of totals) if (weight > bestWeight) { best = bone; bestWeight = weight; }
  return best === null ? null : skinned.skeleton.bones[best];
}

/** Posición de casa del planeta en el mundo (sigue a su hueso aunque el planeta esté volando). */
export function homeWorld(planet, out) {
  planet.bone.updateWorldMatrix(true, false);
  return out.copy(planet.home.position).applyMatrix4(planet.bone.matrixWorld);
}

/** Suelta el planeta al mundo sin moverlo (attach conserva la transformación). Guarda su escala base. */
export function releasePlanet(planet, scene) {
  if (planet.mesh.parent === scene) return;
  scene.attach(planet.mesh);
  planet.baseScale = planet.mesh.scale.x;
}

/** Lo devuelve a su hueso, en su casa exacta: posición, giro y escala originales. */
export function dockPlanet(planet) {
  planet.bone.add(planet.mesh);
  planet.mesh.position.copy(planet.home.position);
  planet.mesh.quaternion.copy(planet.home.quaternion);
  planet.mesh.scale.set(1, 1, 1);
  planet.mesh.visible = true;
}
