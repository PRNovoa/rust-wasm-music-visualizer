import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const at = (path) => new URL(`../${path}`, import.meta.url);
const MB = 1024 * 1024;

// Read a GLB's JSON chunk directly: no WebGL, no loader.
function glbJson(path) {
  const bytes = readFileSync(at(path));
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF', `${path} is not a GLB`);
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
}

test('shipped models have required nodes, cloth attribute and stay in budget', () => {
  const budget = { 'titania-2k.glb': 8 * MB, 'titania-1k.glb': 3 * MB, 'forest.glb': 10 * MB };
  let total = 0;
  for (const [file, limit] of Object.entries(budget)) {
    const size = statSync(at(`public/models/${file}`)).size;
    assert.ok(size <= limit, `${file} is ${(size / MB).toFixed(1)} MB, budget ${limit / MB} MB`);
    total += size;
  }
  assert.ok(total <= 22 * MB, `models total ${(total / MB).toFixed(1)} MB, budget 22 MB`);

  for (const file of ['titania-2k.glb', 'titania-1k.glb']) {
    const json = glbJson(`public/models/${file}`);
    const attributes = json.meshes.flatMap((mesh) => mesh.primitives.map((p) => Object.keys(p.attributes)));
    assert.ok(attributes.some((keys) => keys.includes('_CLOTH')), `${file} has no _CLOTH attribute`);
    assert.ok(json.extensionsUsed.includes('KHR_draco_mesh_compression'));
  }

  const forest = glbJson('public/models/forest.glb');
  const names = new Set(forest.nodes.map((node) => node.name));
  const required = ['Rock', 'Ground', 'FarCard', 'Instances',
    ...[1, 2, 3, 4, 5].map((n) => `HeroTree_${n}`),
    ...['A', 'B', 'C'].flatMap((x) => [`TreeProto_${x}`, `FloraProto_${x}`])];
  for (const name of required) assert.ok(names.has(name), `forest.glb is missing node ${name}`);
  assert.ok(forest.materials.some((m) => m.name === 'flora_glow' && m.emissiveFactor), 'flora_glow must be emissive');
  const instances = forest.nodes.find((node) => node.name === 'Instances').extras;
  for (const key of ['TreeProto_A', 'TreeProto_B', 'TreeProto_C', 'FloraProto_A', 'FloraProto_B', 'FloraProto_C']) {
    const rows = JSON.parse(instances[key]);
    assert.ok(rows.length > 0 && rows.every((row) => row.length === 4 && row.every(Number.isFinite)), key);
  }
});

test('credits name every source the asset scripts use', () => {
  assert.ok(existsSync(at('public/models/CREDITS.md')), 'public/models/CREDITS.md is missing');
  const credits = readFileSync(at('public/models/CREDITS.md'), 'utf8');
  for (const script of ['tools/blender/export_titania.py', 'tools/blender/build_forest.py']) {
    const block = readFileSync(at(script), 'utf8').match(/SOURCES = \[([\s\S]*?)\]/);
    assert.ok(block, `${script} has no SOURCES list`);
    const urls = [...block[1].matchAll(/'(https?:[^']+)'/g)].map((m) => m[1]);
    assert.ok(urls.length > 0);
    for (const url of urls) assert.ok(credits.includes(url), `CREDITS.md does not mention ${url}`);
  }
});

test('Draco decoder ships with the app', () => {
  for (const file of ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js']) {
    assert.ok(existsSync(at(`public/draco/${file}`)), `public/draco/${file} is missing`);
  }
});

// Titania's triangles and `_cloth` values from the shipped GLB, decoded by the app's own Draco
// decoder (public/draco; the wrapper is CommonJS, evaluated here because the app is an ES module).
async function titaniaMesh() {
  const wrapper = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(at('public/draco/draco_wasm_wrapper.js'), 'utf8'))(
    wrapper, wrapper.exports, createRequire(import.meta.url), at('public/draco').pathname, at('public/draco/draco_wasm_wrapper.js').pathname);
  const draco = await wrapper.exports({ wasmBinary: readFileSync(at('public/draco/draco_decoder.wasm')) });
  const bytes = readFileSync(at('public/models/titania-2k.glb'));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  const bin = bytes.subarray(20 + length + 8);
  return json.meshes.flatMap((mesh) => mesh.primitives).map((primitive) => {
    const ext = primitive.extensions.KHR_draco_mesh_compression;
    const view = json.bufferViews[ext.bufferView];
    const data = new Int8Array(bin.buffer, bin.byteOffset + (view.byteOffset ?? 0), view.byteLength);
    const decoder = new draco.Decoder(), buffer = new draco.DecoderBuffer(), mesh = new draco.Mesh();
    buffer.Init(data, data.length);
    assert.ok(decoder.DecodeBufferToMesh(buffer, mesh).ok());
    const read = (id, size) => {
      const out = new draco.DracoFloat32Array();
      decoder.GetAttributeFloatForAllPoints(mesh, decoder.GetAttributeByUniqueId(mesh, id), out);
      const values = Float32Array.from({ length: mesh.num_points() * size }, (_, i) => out.GetValue(i));
      draco.destroy(out);
      return values;
    };
    const position = read(ext.attributes.POSITION, 3), cloth = read(ext.attributes._CLOTH, 1);
    const faces = new Uint32Array(mesh.num_faces() * 3), face = new draco.DracoInt32Array();
    for (let f = 0; f < mesh.num_faces(); f++) {
      decoder.GetFaceFromMesh(mesh, f, face);
      for (let k = 0; k < 3; k++) faces[f * 3 + k] = face.GetValue(k);
    }
    for (const o of [face, mesh, buffer, decoder]) draco.destroy(o);
    return { position, cloth, faces };
  });
}

// Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5).
function closest(p, a, b, c) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const along = (o, u, t) => [o[0] + u[0] * t, o[1] + u[1] * t, o[2] + u[2] * t];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
  const denom = 1 / (va + vb + vc);
  return along(along(a, ab, vb * denom), ac, vc * denom);
}

test("Titania's body light never reaches her face", async () => {
  const { AURA_ANCHORS, NECK_Y } = await import('../src/visualizers/night/cloth.js');
  const MARGIN = 0.05;
  let head = 0, nearest = Infinity;
  for (const { position, cloth, faces } of await titaniaMesh()) {
    const vertex = (i) => [position[3 * i], position[3 * i + 1], position[3 * i + 2]];
    for (let f = 0; f < faces.length; f += 3) {
      const [a, b, c] = [faces[f], faces[f + 1], faces[f + 2]].map(vertex);
      if (Math.max(a[1], b[1], c[1]) <= NECK_Y) continue;
      head++;
      for (const [x, y, z, r] of AURA_ANCHORS) {
        const q = closest([x, y, z], a, b, c);
        const gap = Math.hypot(q[0] - x, q[1] - y, q[2] - z) - r;
        nearest = Math.min(nearest, gap);
        assert.ok(gap > MARGIN, `head triangle ${f / 3} is ${gap.toFixed(3)} m from anchor ${[x, y, z, r]}`);
      }
      // The cloth tips light too: none of them is on the head.
      for (const i of [faces[f], faces[f + 1], faces[f + 2]]) assert.ok(cloth[i] < 0.7, `head vertex ${i} is a cloth tip`);
    }
  }
  assert.ok(head > 1000, `the head was found: ${head} triangles above NECK_Y`);
  console.log(`body light: nearest head triangle ${nearest.toFixed(3)} m outside an anchor`);
});
