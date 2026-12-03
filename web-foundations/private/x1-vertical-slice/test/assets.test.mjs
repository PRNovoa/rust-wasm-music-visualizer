import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';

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
