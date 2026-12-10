// Lay out forest.glb: hero trees as authored, prototypes as InstancedMeshes from the
// `Instances` node's extras, and a far ring of silhouette cards.

/** Ground height at three.js (x, z); the same formula build_forest.py used (Blender y = -z). */
export function groundHeight(x, z) {
  const y = -z, r = Math.hypot(x, y);
  return 0.25 * Math.sin(x * 0.31) * Math.cos(y * 0.27) * Math.min(1, r / 8) + Math.max(0, r - 9) * 0.06;
}

export function layoutForest(THREE, forest) {
  forest.updateMatrixWorld(true);
  const rows = forest.getObjectByName('Instances')?.userData ?? {};
  const placement = new THREE.Matrix4(), turn = new THREE.Matrix4(), size = new THREE.Matrix4();
  for (const [name, json] of Object.entries(rows)) {
    const proto = forest.getObjectByName(name);
    if (!proto || typeof json !== 'string') continue;
    const instances = JSON.parse(json);
    const toProto = proto.matrixWorld.clone().invert();
    proto.traverse((part) => {
      if (!part.isMesh) return;
      const local = toProto.clone().multiply(part.matrixWorld); // the part inside its prototype
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, instances.length);
      mesh.name = `${name}_instances`;
      instances.forEach(([x, z, scale, rotY], i) => {
        placement.makeTranslation(x, groundHeight(x, z), z)
          .multiply(turn.makeRotationY(rotY)).multiply(size.makeScale(scale, scale, scale)).multiply(local);
        mesh.setMatrixAt(i, placement);
      });
      mesh.computeBoundingSphere();
      forest.add(mesh);
    });
    proto.visible = false; // kept in the tree so its geometry is disposed with the rest
  }
  const card = forest.getObjectByName('FarCard');
  if (card) {
    for (let i = 0; i < 16; i++) { // far ring of trunk silhouettes, closing the clearing
      const angle = i / 16 * Math.PI * 2, x = Math.cos(angle) * 32, z = -Math.sin(angle) * 32;
      const copy = card.clone();
      copy.position.set(x, groundHeight(x, z), z);
      copy.rotation.set(0, angle + Math.PI / 2, 0);
      copy.scale.setScalar(14);
      forest.add(copy);
    }
    card.visible = false;
  }
  const rock = forest.getObjectByName('Rock');
  return { rockTop: rock ? new THREE.Box3().setFromObject(rock).max.y : 0.55 };
}
