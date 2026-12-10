// Test only (?test, loaded on demand by main.js): read back where the GPU bent three real
// glowing plants, to compare with rust/src/foliage.rs `bend` (test/e2e). The probe material is
// patched by the same patchFoliage as the scene's, with the readback stage after the bend.
import { patchFoliage } from './foliage.js';

/** Bent world positions of the luminous tip of the three flora_glow instances nearest the
 *  clearing centre (where the kicks reach), with what Rust needs to recompute them: rest
 *  position, root, height in metres and relative height; and the tallest bent plant in the
 *  scene. `motion` ({ breath: [radius, end, age, strength], pulseAge, pulseStrength, unfurl })
 *  sets the breath, pulse and unfurl uniforms for this readback only. */
export function probeFoliage(THREE, renderer, scene, motion) {
  const plants = [];
  scene.traverse((o) => { if (o.isInstancedMesh && o.material?.name === 'flora_glow' && o.count >= 3) plants.push(o); });
  const real = plants[0];
  if (!real) return null;
  const { foliage: shared, foliageHeight: height } = real.material.userData;
  // The luminous tip: the highest vertex of the plant in its local space.
  const position = real.geometry.attributes.position;
  let top = 0;
  for (let i = 1; i < position.count; i++) if (position.getY(i) > position.getY(top)) top = i;
  const tip = new THREE.Vector3().fromBufferAttribute(position, top);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...tip.toArray(), ...tip.toArray(), ...tip.toArray()], 3));
  const material = new THREE.MeshBasicMaterial({ toneMapped: false, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  patchFoliage(material, height, shared, { probe: true });
  const mesh = new THREE.InstancedMesh(geometry, material, 3);
  const m = new THREE.Matrix4();
  const distance = (at) => { real.getMatrixAt(at, m); const p = new THREE.Vector3().setFromMatrixPosition(real.matrixWorld.clone().multiply(m)); return Math.hypot(p.x, p.z); };
  const picks = [...Array(real.count).keys()].sort((a, b) => distance(a) - distance(b)).slice(0, 3);
  picks.forEach((at, i) => { real.getMatrixAt(at, m); mesh.setMatrixAt(i, m); });
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorld.copy(real.matrixWorld);
  const probeScene = new THREE.Scene();
  probeScene.matrixWorldAutoUpdate = false;
  probeScene.add(mesh);
  const target = new THREE.WebGLRenderTarget(3, 1, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false });
  const previous = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  const motionUniforms = ['uBreath', 'uPulseAge', 'uPulseStrength'];
  const saved = motionUniforms.map((name) => shared[name].value.clone());
  const savedUnfurl = shared.uUnfurl.value;
  if (motion?.unfurl !== undefined) shared.uUnfurl.value = motion.unfurl;
  const unfurl = shared.uUnfurl.value;
  if (motion) {
    shared.uBreath.value.fromArray(motion.breath);
    shared.uPulseAge.value.fromArray(motion.pulseAge);
    shared.uPulseStrength.value.fromArray(motion.pulseStrength);
  }
  const used = Object.fromEntries(motionUniforms.map((name) => [name, shared[name].value.toArray()]));
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(probeScene, new THREE.OrthographicCamera());
  motionUniforms.forEach((name, i) => shared[name].value.copy(saved[i]));
  shared.uUnfurl.value = savedUnfurl;
  const pixels = new Float32Array(12);
  renderer.readRenderTargetPixels(target, 0, 0, 3, 1, pixels);
  renderer.setRenderTarget(previous.target);
  renderer.setClearColor(previous.color, previous.alpha);
  target.dispose(); material.dispose(); geometry.dispose(); mesh.dispose();
  const uniform = (name) => shared[name].value;
  // The tallest bent plant in metres: foliage.js TALLEST (and so BEND_BOUND) must cover it.
  let tallest = 0;
  const scale = (matrix) => new THREE.Vector3().setFromMatrixColumn(matrix, 1).length();
  scene.traverse((o) => {
    const own = [o.material].flat().find((x) => x?.userData.foliageHeight)?.userData.foliageHeight;
    if (!o.isMesh || !own) return;
    if (!o.isInstancedMesh) { tallest = Math.max(tallest, own * scale(o.matrixWorld)); return; }
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); tallest = Math.max(tallest, own * scale(o.matrixWorld.clone().multiply(m))); }
  });
  return {
    tallest,
    windPhase: uniform('uWindPhase'), windStrength: uniform('uWindStrength'), flutterPhase: uniform('uFlutter'),
    breath: used.uBreath, pulseAge: used.uPulseAge, pulseStrength: used.uPulseStrength, unfurl,
    plants: picks.map((at, i) => {
      real.getMatrixAt(at, m);
      const placed = real.matrixWorld.clone().multiply(m);
      const root = new THREE.Vector3().applyMatrix4(placed);
      const size = new THREE.Vector3().setFromMatrixColumn(placed, 1).length();
      return {
        gpu: [...pixels.slice(i * 4, i * 4 + 3)], written: pixels[i * 4 + 3],
        rest: tip.clone().applyMatrix4(placed).toArray(), root: [root.x, root.z],
        tall: height * size, h: Math.min(Math.max(tip.y / height, 0), 1),
      };
    }),
  };
}
