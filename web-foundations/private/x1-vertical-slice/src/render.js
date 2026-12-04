// Drawing: the WebGL renderer, the post-processing chain and the quality tiers. Rust
// (rust/src/quality.rs) decides the tier and every number in it; this file copies them in.
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY_EXPORTS = ['quality_new', 'quality_free', 'quality_step'];
// Mirrors QUALITY in rust/src/quality.rs.
const QUALITY = ['high', 'announce', 'pixelRatio', 'bloom', 'bloomStrength', 'bloomRadius', 'bloomThreshold',
  'smaa', 'shadowSize', 'exposure', 'fireflies', 'fogCards'];

/** Rust's frame statistics: one `step` per frame returns the tier to draw with. */
export function createQuality(kernel) {
  let pointer = kernel.quality_new();
  return {
    // manual: -1 automatic, 0 force high, 1 force low.
    step({ interval, playing, width, pixelRatio, manual }) {
      if (!pointer) throw Error('Quality is disposed');
      const at = kernel.quality_step(pointer, interval, playing ? 1 : 0, width, pixelRatio, manual);
      const out = new Float32Array(kernel.memory.buffer, at, QUALITY.length);
      return Object.fromEntries(QUALITY.map((name, i) => [name, out[i]]));
    },
    dispose() {
      if (pointer) kernel.quality_free(pointer);
      pointer = 0;
    },
  };
}

/** Throws if WebGL2 is unavailable; the host shows the error. */
export function createRenderer({ canvas, scene, camera, THREE }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false; // the composer renders several passes; count the whole frame

  const composer = new EffectComposer(renderer);
  // UnrealBloomPass halves the composer's size for its first mip, so bloom runs at half resolution.
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0, 1);
  const smaa = new SMAAPass();
  const passes = [new RenderPass(scene, camera), bloom, smaa, new OutputPass()];
  for (const pass of passes) composer.addPass(pass);

  let tier = null, frames = 0, disposed = false;
  const size = { width: 1, height: 1 };

  function setSize(width, height) {
    size.width = width; size.height = height;
    const pixelRatio = tier?.pixelRatio ?? 1;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height); // also recreates the render targets after a context loss
  }

  return {
    renderer,
    /** Apply Rust's tier values; cheap when nothing changed. */
    setQuality(next) {
      const changed = !tier || QUALITY.some((name) => name !== 'announce' && next[name] !== tier[name]);
      if (!changed) return false;
      const resize = next.pixelRatio !== tier?.pixelRatio;
      tier = next;
      renderer.toneMappingExposure = tier.exposure;
      bloom.enabled = Boolean(tier.bloom);
      Object.assign(bloom, { strength: tier.bloomStrength, radius: tier.bloomRadius, threshold: tier.bloomThreshold });
      smaa.enabled = Boolean(tier.smaa);
      if (resize) setSize(size.width, size.height);
      return true;
    },
    get quality() { return !tier || tier.high ? 'high' : 'low'; },
    get composer() { return Boolean(tier?.bloom || tier?.smaa); },
    setSize,
    render() {
      if (disposed) return;
      renderer.info.reset();
      // Low tier draws straight to the canvas, keeping the canvas's own antialiasing.
      if (tier?.bloom || tier?.smaa) composer.render(); else renderer.render(scene, camera);
      frames++;
    },
    get info() { return { drawCalls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, frames }; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const pass of passes) pass.dispose();
      composer.dispose(); // its own two render targets
      renderer.dispose();
    },
  };
}
