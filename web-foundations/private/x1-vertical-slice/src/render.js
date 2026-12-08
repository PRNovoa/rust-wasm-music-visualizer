// Drawing: the WebGL renderer and the post-processing chain. Rust (rust/src/quality.rs) gives
// every number of the one authored scene and the view (letterbox, reveal); this file copies
// them in. Every screen and GPU draws the same scene; a slower GPU draws it at a lower FPS.
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY_EXPORTS = ['quality_new', 'quality_free', 'quality_step'];
// Mirrors QUALITY in rust/src/quality.rs.
const QUALITY = ['pixelRatio', 'bloomStrength', 'bloomRadius', 'bloomThreshold', 'shadowSize', 'exposure',
  'fireflies', 'fogCards', 'letterbox', 'reveal', 'fogScale', 'sceneExposure'];
// Values that change every frame during the reveal or with the window: not a scene change.
const VIEW = ['letterbox', 'reveal', 'fogScale', 'sceneExposure'];

/** Renderer names that positively identify software rendering (no graphics card in use). A
 *  masked or unknown name proves nothing: the browser may hide the real one. */
export const isSoftwareRenderer = (name) => /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render driver/i.test(String(name ?? ''));

/** Rust's view state: one `step` per frame returns the numbers to draw with. */
export function createQuality(kernel) {
  let pointer = kernel.quality_new();
  return {
    // ready: the scene's models settled, so the reveal may start.
    step({ interval, width, height, pixelRatio, ready, reducedMotion }) {
      if (!pointer) throw Error('Quality is disposed');
      const at = kernel.quality_step(pointer, interval, width, height, pixelRatio, ready ? 1 : 0, reducedMotion ? 1 : 0);
      const out = new Float32Array(kernel.memory.buffer, at, QUALITY.length);
      return Object.fromEntries(QUALITY.map((name, i) => [name, out[i]]));
    },
    dispose() {
      if (pointer) kernel.quality_free(pointer);
      pointer = 0;
    },
  };
}

/** Throws if accelerated WebGL2 is unavailable; the host shows the setup message. The browser
 *  is asked for its high-performance GPU, but it (and the OS) decide which card that is.
 *  `allowSoftware` is the test-only bypass (?test&allowSoftware=1). */
export function createRenderer({ canvas, scene, camera, THREE, allowSoftware = false }) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: false /* SMAA in the composer instead */, powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: !allowSoftware,
  });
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
  let bar = 0; // each letterbox bar's share of the canvas height (Rust)
  // The drawn band between the bars, in CSS pixels from the bottom.
  const band = () => {
    const height = Math.max(1, Math.round(size.height * (1 - 2 * bar)));
    return { y: Math.round((size.height - height) / 2), height };
  };

  function setSize(width, height) {
    size.width = width; size.height = height;
    const pixelRatio = tier?.pixelRatio ?? 1;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, band().height); // also recreates the render targets after a context loss
  }

  return {
    renderer,
    /** Apply Rust's values; cheap when nothing but the view changed. */
    setQuality(next) {
      renderer.toneMappingExposure = next.sceneExposure; // the loading reveal fades it in
      const changed = !tier || QUALITY.some((name) => !VIEW.includes(name) && next[name] !== tier[name]);
      if (!changed) return false;
      const resize = next.pixelRatio !== tier?.pixelRatio;
      tier = next;
      Object.assign(bloom, { strength: tier.bloomStrength, radius: tier.bloomRadius, threshold: tier.bloomThreshold });
      if (resize) setSize(size.width, size.height);
      return true;
    },
    /** Rust's letterbox; true if it changed (the camera aspect must follow the band). */
    setLetterbox(next) {
      if (next === bar) return false;
      bar = next;
      setSize(size.width, size.height);
      return true;
    },
    get aspect() { return size.width / band().height; },
    composer: true,
    setSize,
    render() {
      if (disposed) return;
      renderer.info.reset();
      // Letterbox: clear the whole canvas black, then draw only the band between the bars.
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, size.width, size.height);
      if (bar > 0) {
        renderer.setClearColor(0x000000, 1);
        renderer.clear();
        const { y, height } = band();
        renderer.setViewport(0, y, size.width, height);
        renderer.setScissor(0, y, size.width, height);
        renderer.setScissorTest(true);
      }
      composer.render();
      frames++;
    },
    get info() { return { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, frames }; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const pass of passes) pass.dispose();
      composer.dispose(); // its own two render targets
      renderer.dispose();
    },
  };
}
