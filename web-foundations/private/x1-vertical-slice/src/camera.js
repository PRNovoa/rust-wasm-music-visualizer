// The camera: Rust (rust/src/camera.rs) composes one continuous shot from the song's slow storm
// tension (close when calm, wider through builds and storms, never on single beats) and eases
// the viewer's nudge back on release. This file forwards pointer, wheel and keyboard input and
// the tension, and copies the position and target into the Three.js camera.
export const CAMERA_EXPORTS = ['camera_new', 'camera_free', 'camera_step'];
const RADIANS_PER_PX = 0.005;
const METRES_PER_WHEEL = 0.004; // per wheel delta unit (pixels)
const WHEEL_HOLD_MS = 400; // a wheel turn (or a camera key) counts as held this long, so the spring waits

export function createCameraRig(kernel, camera, canvas, listen) {
  let pointer = kernel.camera_new();
  const nudge = [0, 0, 0];
  let dragging = null, wheelUntil = 0;
  listen(canvas, 'pointerdown', (event) => {
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture?.(event.pointerId);
  });
  listen(canvas, 'pointermove', (event) => {
    if (dragging?.id !== event.pointerId) return;
    // Drag right: look from further right (azimuth up); drag up: look from higher (polar down).
    nudge[0] -= (event.clientX - dragging.x) * RADIANS_PER_PX;
    nudge[1] -= (event.clientY - dragging.y) * RADIANS_PER_PX;
    dragging.x = event.clientX; dragging.y = event.clientY;
  });
  const release = (event) => { if (dragging?.id === event.pointerId) dragging = null; };
  listen(canvas, 'pointerup', release);
  listen(canvas, 'pointercancel', release);
  listen(canvas, 'wheel', (event) => {
    event.preventDefault();
    nudge[2] += event.deltaY * METRES_PER_WHEEL;
    wheelUntil = performance.now() + WHEEL_HOLD_MS;
  }, { passive: false });

  return {
    /** A keyboard nudge (radians azimuth and polar, metres of distance), held like a wheel turn. */
    look(azimuth, polar, distance) {
      nudge[0] += azimuth; nudge[1] += polar; nudge[2] += distance;
      wheelUntil = performance.now() + WHEEL_HOLD_MS;
    },
    /** One frame: media time drives the composition, `delta` the ease-back; `aspect` is the
     *  drawn band; `tension` is the signal's storm tension (0..1). */
    step({ time, delta, reducedMotion, aspect, tension }) {
      if (!pointer) return;
      const held = dragging !== null || performance.now() < wheelUntil;
      const at = kernel.camera_step(pointer, time, delta, nudge[0], nudge[1], nudge[2], held ? 1 : 0, reducedMotion ? 1 : 0, aspect, tension);
      const [x, y, z, tx, ty, tz] = new Float32Array(kernel.memory.buffer, at, 6);
      nudge.fill(0);
      camera.position.set(x, y, z);
      camera.lookAt(tx, ty, tz);
    },
    dispose() {
      if (pointer) kernel.camera_free(pointer);
      pointer = 0;
    },
  };
}
