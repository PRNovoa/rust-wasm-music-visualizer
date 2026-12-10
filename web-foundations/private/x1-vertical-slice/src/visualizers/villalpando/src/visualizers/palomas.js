// Las palomas de los palomares. In Tierra de Campos the dovecotes were built to keep
// pigeons; a loud bang sends a flock out of them, round in a wide circle and back
// home. Here a strong beat (or the P key) does the same. At night they roost.

const BIRDS = 18;
const FLIGHT = 11; // seconds from take-off to landing

function bird(THREE) {
  // A body and two wings, one flat triangle each. aWing marks how far a vertex is
  // along the wing (0 at the body, 1 at the tip) so the shader can flap it.
  const positions = [
    // body (two triangles, a thin diamond seen from above)
    0, 0, -0.17, 0.035, 0, 0, 0, 0, 0.13,
    0, 0, -0.17, 0, 0, 0.13, -0.035, 0, 0,
    // left wing
    -0.02, 0, -0.06, -0.3, 0, 0.02, -0.02, 0, 0.06,
    // right wing
    0.02, 0, -0.06, 0.02, 0, 0.06, 0.3, 0, 0.02,
  ];
  const wing = [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * @param {object} THREE three.js namespace
 * @param {object} root scene group
 * @param {number[][]} homes dovecotes as [x, z] on the ground
 * @param {number} ground y of the ground
 */
export function createPigeons(THREE, root, homes, ground) {
  const geometry = bird(THREE);
  const phases = new Float32Array(BIRDS);
  for (let i = 0; i < BIRDS; i++) phases[i] = (i * 2.399) % (Math.PI * 2);
  geometry.setAttribute('aFlap', new THREE.InstancedBufferAttribute(phases, 1));
  const material = new THREE.MeshStandardMaterial({ color: '#8d8f96', roughness: 0.9, side: THREE.DoubleSide });
  const uTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aWing;
attribute float aFlap;
uniform float uTime;`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
transformed.y += sin(uTime * 15.0 + aFlap) * aWing * 0.16;`);
  };
  material.customProgramCacheKey = () => 'campo-de-trigo-palomas';
  const flock = new THREE.InstancedMesh(geometry, material, BIRDS);
  flock.name = 'Palomas';
  flock.visible = false;
  flock.frustumCulled = false;
  root.add(flock);

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const look = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  let start = -Infinity;
  let home = homes[0];
  let launches = 0;

  // Where bird i is, t seconds into the flight: up out of the dovecote, two wide
  // loops round it at different heights, then down and home again.
  // They circle over the field between their dovecote and the road, where you can see them.
  function place(i, t, target) {
    const centre = [home[0] * 0.45, home[1] * 0.45];
    const lift = Math.min(1, t / 1.6);
    const k = i / BIRDS;
    const radius = 6 + (k * 7.3) % 4;
    const height = 4 + ((k * 13.1) % 3);
    const spin = t * (0.75 + (k * 5.7) % 0.25) + k * 1.1;
    const fall = Math.min(1, Math.max(0, (FLIGHT - t) / 2.5));
    const away = Math.min(lift, fall); // 0 at the dovecote, 1 out over the field
    const ease = away * away * (3 - 2 * away);
    target.set(
      home[0] + (centre[0] + Math.cos(spin) * radius - home[0]) * ease,
      ground + 1.6 + height * (1 - (1 - away) * (1 - away)) + Math.sin(t * 2 + i) * 0.25,
      home[1] + (centre[1] + Math.sin(spin) * radius - home[1]) * ease,
    );
  }

  return {
    flock,
    get flying() { return flock.visible; },
    /** Send the flock out of one of the dovecotes, unless it is already flying. */
    launch(clock) {
      if (flock.visible) return false;
      home = homes[launches++ % homes.length];
      start = clock;
      flock.visible = true;
      return true;
    },
    update(clock, still) {
      uTime.value = clock;
      const t = clock - start;
      if (still || t < 0 || t > FLIGHT) { flock.visible = false; return; }
      for (let i = 0; i < BIRDS; i++) {
        place(i, t, position);
        place(i, t + 0.08, ahead);
        look.lookAt(position, ahead, up); // -z, the beak, points where they are going
        quaternion.setFromRotationMatrix(look);
        matrix.compose(position, quaternion, scale);
        flock.setMatrixAt(i, matrix);
      }
      flock.instanceMatrix.needsUpdate = true;
    },
  };
}
