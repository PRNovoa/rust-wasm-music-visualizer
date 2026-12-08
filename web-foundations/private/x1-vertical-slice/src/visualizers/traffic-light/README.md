# Traffic Light

A listening signal. A 3D traffic light lights a lamp for each tone band that is playing:
**bass → red, mids → amber, highs → green**. Tones played together light several lamps at
once, and silence turns every lamp off. The listener starts to notice which registers a song
lives in, and when they enter and leave.

Built on a copy of the X1 / Tidal Orrery host (`../../` → `x1-vertical-slice/`). The baseline
files are unchanged there. This folder is a self-contained app.

## Run, test, build

From this folder, with Node 22.12+ and Rust with `wasm32-unknown-unknown`:

```sh
npm ci
npm run dev -- --host 127.0.0.1
npx playwright install chromium
npm test        # Rust tests, unit tests, Wasm ABI check, Chromium e2e
```

The 12 s test tone plays bass → mid → high → blend → silence, so the light should go
red → amber → green → (every band in the blend) → dark. Add `?test=1` to the URL and read
`orreryTest().values.lamps` in the console: a bitmask, 1 red + 2 amber + 4 green
(so 5 = red and green, 7 = all three, 0 = dark).

## Feature → property → perception

| Feature (kind) | Rust / Wasm | Visual property | What the listener perceives |
| --- | --- | --- | --- |
| Bass / mid / high bands (Measured) | `select_lamps(previous, bass, mid, high)` | Which lamps are lit | "The colours tell me which registers are playing" |
| Loudest band < 0.002 (Measured) | `select_lamps` → 0 | All lamps dark | Silence is visible as an unlit signal |
| Each band vs its own recent peak (Measured) | `follow_peak`, `relative_level` 0–1 | Lit lamp emissive 0.35–1.6, halo 0.2–1, coloured spill light | A tone growing stronger burns brighter; a fading tone dims |
| Bass vs its recent peak (Measured, the red lamp's band) | `relative_level` 0–1 | Tree canopies swell up to 15% | "The trees breathe with the bass"; held at rest by Reduce motion |
| Green lamp (high band vs its recent peak, Measured) | `select_lamps`, `relative_level` | Street lights bend towards the road, tip up to ~8.6° | "The lampposts bend with the highs"; straight when green is off or under Reduce motion |
| Amber lamp (mid band vs its recent peak, Measured) | `select_lamps`, `relative_level` | Windows grow around their centres, up to 20% | "The buildings breathe with the mids"; normal size when amber is off or under Reduce motion |
| Beat onset (Computed, `src/rhythm.js`) | — | Pedestrian signal flips wait ↔ cross | "The crossing walks in time with the music" |
| Beat onset (Computed, `src/rhythm.js`) | — | Street lights flare, then fade (time constant 0.2 s) | "The whole street pulses with the beat" |
| Beat onset + tempo (Computed, `src/rhythm.js`) | — | The pigeon's head bobs once every two beats | "The pigeon nods along in half time"; frozen by Reduce motion |

All mappings are **Designed**. This is not pitch detection. The host measures three frequency
bands (35–250 Hz, 250–2000 Hz, 2–10 kHz), and the lamps show which of them are playing.

## The Rust rule: `select_lamps` (in `rust/src/lib.rs`)

- Each band is cleaned with `unit()`: NaN or infinity becomes 0, and values are clamped to 0..1.
- If the loudest band is under `LAMP_SILENCE = 0.002`, it returns 0 (dark). This is tiny on
  purpose: real music measures only about 0.01–0.05 per band (see `src/features.js`), and an
  earlier 0.03 cutoff meant lamps only lit on bass hits.
- A band counts as "playing" when it is **comparable to the loudest band**, not above a fixed
  level. In real music every band carries some energy, so a fixed threshold would leave all
  three lamps on nearly all the time. The loudest band is always lit.
- **Hysteresis:** a dark lamp switches on at `LAMP_ON = 0.4` × the loudest band. A lit lamp
  stays on until it drops below `LAMP_OFF = 0.3` ×. Without the gap, a band hovering near the
  threshold flickers every frame.
- `previous` is last frame's bitmask, supplied by the caller (no hidden globals). It is
  rounded and clamped to 0..7, and NaN counts as 0.
- `src/main.js` stores `lamps` and resets it to 0 in `clearHistory()` on seek, reset and
  tab-return, so a new position never inherits the old colours.

## Lamp brightness: `follow_peak` and `relative_level` (in `rust/src/lib.rs`)

- Real music measures only about 0.01–0.05 per band, so brightness can't use the raw level.
  Each band is compared with its own recent peak instead.
- `follow_peak(previous, input, delta)` jumps up to a louder input at once, then decays with
  `PEAK_TAU = 5` s. It never drops below `PEAK_FLOOR = 0.01`, so near-silence is not
  stretched to full brightness. Like `smooth`, delta is capped at 0.1 s.
- `relative_level(input, peak)` is the band's share of that peak, 0..1.
- `src/main.js` keeps one peak per band and resets them in `clearHistory()`.
- The visualizer maps a lit lamp to an emissive of `0.35 + level^1.5 × 1.25`. The 1.5 power
  makes dimming visible sooner, and a lit lamp never drops below 0.35, so it always reads as on.
- The emissive is capped at 1.6 on purpose. Higher values made tone mapping wash the lamp
  colours out to pastel, and only the main light (with its coloured point lights) still looked
  right. Extra brightness shows instead as a soft additive halo in front of each lit lamp, with
  opacity `0.2 + level^1.5 × 0.8`.
- The halo fades out as the camera moves behind a light (`onBeforeRender` compares the light's
  facing with the direction to the camera), so glow never leaks around the back of a housing.
  Each halo has its own material for this; the 64×64 glow texture is shared and built from raw
  pixels, so it also works in Node tests.

## Pedestrian crossing (in `src/main.js`)

- `rhythm.js` reports a detected beat as `beatPulse === 1` for exactly one frame.
- On each beat, `main.js` flips `walk` (wait ↔ cross) and passes it as `values.walk`.
- Flips are at least `CROSS_MIN_INTERVAL = 0.34` s apart (track time). This skips half-beats,
  so the signal alternates on the main beat (measured: every ~0.55 s on the Thais Theme at
  60–70 s). It also keeps flashing under 3 per second (WCAG 2.3.1).
- `clearHistory()` resets it to wait on seek, reset, loop restart and tab-return.
- It is a light change, not motion, so it keeps working under Reduce motion.

## What changed from the baseline copy

| File | Change |
| --- | --- |
| `rust/src/lib.rs` | + `select_lamps`, `follow_peak`, `relative_level` and their Rust tests; − the Orrery mappings (`aperture`, `core_scale`, `radiance`, `assembly_twist`) |
| `src/main.js` | Imports `visualizers/traffic-light.js`; keeps `lamps` state; checks the `select_lamps` export; flips the pedestrian `walk` state on beats; keeps per-band `peaks` for lamp brightness; frames the camera on light A; renders VSM (soft) shadows |
| `src/camera.js` | New: camera placement math (kept out of building A and above the street), unit-tested |
| `src/visualizers/traffic-light.js` | New module: pole, housing, three lamps with visors, point lights, pedestrian crossing, street, street lights, pigeon, disposal |
| `index.html` | Title, labels, correspondence table, help text |
| `test/traffic-light.test.mjs` | Every lamp combination, band brightness, pedestrian crossing, reduced motion, dispose-once |
| `test/camera.test.mjs` | New: every turn, height angle and zoom stays out of building A and above the street |
| `test/wasm-boundary.mjs` | `select_lamps` export, silence, two tones at once, hostile inputs |
| `test/e2e/instrument.spec.js` | Heading names; a playing file lights at least one lamp and brings a band near its peak |

`public/architecture.html` ("See how it works") explains this visualizer: one frame from file to street, every Rust function, and what follows what.

## Street backdrop

The lights stand in a very simple four-corner intersection. The street is Designed and not
audio-driven:
- dark asphalt: an 11-unit main road (along x) and a 10-unit side street (along z)
- road markings (one instanced mesh, 1 draw call): a dashed centre line down both streets (2-unit
  dashes, 2-unit gaps) and a stop line before each crosswalk across the inbound half, assuming
  right-hand traffic
- four identical corners, each a light-grey sidewalk slab (0.12 curb; 5 units along the side
  street, 5.6 along the main road) lined with buildings (A, B, D and E)
- both roads run 90 units out, past the camera far plane (80), so they fade into the fog
  (fully opaque at 70) and read as reaching the horizon
- each corner has two rows of buildings, one along each street, 10 units deep and split by
  2.5-unit alleys; lengths (7–14) and six greys cycle so neighbours differ. Walls share one
  material per grey
- zebra crossings on all four legs, set back 1.5 units (`zebraGap`) from the intersection
- a sun, high and steep (40 up, 13 across) so the tall buildings do not shade the whole
  intersection. Its shadows are deliberately soft and light: the host copy renders VSM shadow
  maps (`src/main.js`), blurred with `radius` 12 over 16 samples at 70% `intensity`, from a
  1024² map over an 80 × 80 area centred on the intersection
- world light kept low so the signals and street lights stand out: sky (hemisphere) 0.5, sun 0.8,
  fill 0.25
- sidewalk detail: 1×1 paving tiles (a 32×32 texture built from raw pixels, mapped in world
  space so the joints line up across slabs) and lighter curb stones along every road edge
- building detail: a slightly different grey per building, a darker base band, a roof cornice,
  framed windows on every street-facing wall, and a door in the middle of each. Windows
  and doors are drawn as four `InstancedMesh`es (frames and glass, frames and doors), so they
  cost 4 draw calls in total.
  They are one-sided planes facing out of the wall, so a camera inside a building does not see them.
  Windows (frames and glass, not doors) grow with the amber lamp: lit, each scales around its
  own centre by 1 + 0.2 × amber strength^1.5 (up to 20%); dim or off, they shrink back. Instance
  matrices are rebuilt only when that changes. Reduced motion holds them at normal size.
  Potted plants: a terracotta window box with a lumpy row of leaves under one window in three
  (a fixed hash, so the same windows every load), about half with five red flowers, only on
  buildings starting within 30 units of the intersection (the far, fogged rows have none). Each
  box hangs flush from its frame's bottom edge (1.2 × scaleY × grow below the window centre),
  stands in front of frame and glass and is narrower than the frame, so it moves down as the
  window grows and never clips it. Three instanced meshes, no shadow casting. Like the one-sided
  windows, they are only drawn from the street side of their wall: when the camera is behind the
  wall plane (inside the building), the vertex shader collapses that instance to a point, so no
  box floats in front of a camera that has clipped into a building. They use their own copy of
  the leaf material, so the trees are unaffected.
- a pancake decal (`public/decals/pan3.svg`, a sticker with a white outline) on the back of
  light E's housing, the light diagonally opposite light A, facing away from its lamps. The
  camera orbits light A, so it rarely faces this side: it is a find for whoever looks from
  behind light E. Low on the box, 0.55 housing units tall (0.41 in the scene, about 17 cm; width
  from the image's proportions, 0.52 housing units for this one, inside the box's 0.95), its
  bottom 0.17 above the box bottom, 0.01 off its back face. `main.js` passes its URL as
  `options.decalUrl`; the SVG is drawn once onto a canvas (1024 on its longer side;
  `CanvasTexture`, sRGB, a faint emissive so it reads at night) and the plane stays hidden until
  then. Without a URL (the Node unit tests) it never loads. One-sided, like the windows. The SVG copy has `width`/`height` added: with only a
  `viewBox`, some browsers load it at 0 × 0
- scale is taken from the signal: its 2.4-unit housing is about 1 m, so a storey is 5 units, a
  door 2.1 × 3.75 and a window 1.75 × 2.4 (columns every 3.2, centred on each wall). Buildings
  are 2–6 storeys
- variance per building, each cycled through a list of a different length (`STOREYS` 9,
  `WINDOW_STYLES` 4, shades 6, lengths 6) so combinations rarely repeat: height, window style
  (standard, wide and low, or narrow and tall, set by per-instance scale) and, on every third
  building, a rooftop structure
- corner A's corner building, right behind the main light, is merged with its two neighbours
  into one 21.5 × 22 block (`corner(..., merged)`), so the main light stands against a single
  long facade; the rows continue after it. It is 6 storeys (roof at y ≈ 29), above the highest
  the orbit camera can go (3.78 + 20 × cos 0.35 ≈ 22.6), so its roof is never in view
- a bench (wooden slats on two dark metal side frames, 2.9 long, seat at 0.8) in front of the
  main-road wall of the corner building nearest the main light, just past its corner, facing
  the street, with its back about 0.6 off the wall
- trees: 32 low-poly trees (trunk and two canopy blobs), about 1.8 in from the
  curb in the gaps between each side's street lights, so lamps and trees alternate. Sizes and
  turns cycle per tree. Texture comes from the geometry: every vertex is nudged in or out by a
  hash of its position (shared corners move together, so no cracks) and every face gets its own
  shade between two autumn oranges, burnt orange to amber (two browns on the trunk), via vertex
  colours and flat shading. Each tree stands in a square 2 × 2 planter (stone rim and soil)
  snapped to a paving-tile corner, so its edges sit on the 1 × 1 tile joints. Five
  `InstancedMesh`es. The canopies breathe with the bass band, the red lamp's band, from the same
  level (`values.levels[0]`): up to 15% larger at the peak, around the canopy centre (instance
  matrix = tree base × lift × scale × blob offset), rebuilt only when the level changes. Reduced
  motion holds them at rest size.
- street lights: 32 lampposts (8.5 tall, arm over the road) every 18 units along both sidewalks
  of both streets, sides staggered by 9, starting past the crosswalks. Each has a warm lens and
  a broad, soft pool of light on the ground (16 units across, additive, its own texture with
  alpha (1 − r²)² so the centre stays wide and the rim fades gently). They are five
  `InstancedMesh`es sharing one set of matrices. On each beat (`features.beatPulse === 1`) the
  lens and pool flare (emissive 1.4 → 2.6, pool opacity 0.28 → 0.45: a high resting level so a
  beat brightens the street rather than flashing it) and fade with a 0.2 s time
  constant. Flares are at least 0.34 s apart (under 3/s, WCAG 2.3.1), and a seek that moves time
  backwards re-arms them. Light only, so they keep pulsing under reduced motion. On the side
  street the east side is the staggered one, so no lamp stands at the default camera. They bend
  with the green lamp: lit, each post curves towards the road while its base stays planted
  (a cantilever curve, x += bend × y² / (2 × post height), tip angle 0.15 rad × green
  strength^1.5, up to ~8.6°), with arm, head and lens riding on the top; dim or off, they
  straighten. The curve is applied in the vertex shader (`onBeforeCompile`, one shared uniform,
  12 height segments on the post), so instance matrices never change; only the ground pool
  slides, by the head's offset. The street lights use their own copy of the pole material, so
  the traffic lights stay straight. Reduced motion keeps them straight. Their shadows do not
  bend (the shadow pass uses the stock depth material), which the soft, faint shadows hide

## Four traffic lights

`buildLight()` builds one light: post, head with three lamps, and a pedestrian signal. The lights
do not move (an earlier idle sway, larger with bass, was removed).
There is one light per corner, standing between the corner and that corner's crosswalk, on the
corner's diagonal: `cornerInset` (1 unit) in from both curbs.

A low-poly pigeon (spheres, cones and boxes: blue-grey body, green neck, orange eyes, dark wing
bars and tail tip, pink feet) perches on top of light A's housing. It faces +x turned 40° to its
right (rotation.y −40°), so the default camera sees it mostly side-on, a little towards the
viewer. Its head bobs forward and back with a slight dip in half time: one bob lasts two beats
(from `features.bpm`, 120 BPM until a tempo is known), and a new one starts on the first onset
after the previous bob is 90% done, so extra onsets do not double it. With no beats it rests.
The bob freezes under reduced motion.

Each light faces a different approach into the intersection: A (the main light) faces +z
toward the camera, B faces −x, D faces +x and E faces −z. Each pedestrian signal faces its
corner's crosswalk.

All four lights share their lamp and signal materials, so they always show the same lamps
and the same wait/cross state from one update. Only light A (the original) has the coloured
point lights that spill onto the street. Twelve point lights would make every pixel's
lighting cost about four times as much.

It is all plain boxes and shared geometry in `src/visualizers/traffic-light.js`, freed by
the same `dispose()`.

The copied `src/main.js` changes the host's framing to show the whole intersection:
- view angle −8° and height angle 22°, centred on traffic light A at its amber lamp
  (−3.8, 3.78, −0.4), 17.3 units away in a straight line (20 on narrow screens)
- Camera controls has two sliders: View angle turns the camera around the scene (−180…180°) and
  Height angle tilts it from 70° below the light (looking up) to 70° above (looking down), the
  same limits as dragging (`MAX_ELEVATION`). Below the light the camera comes in along its line
  of sight so it stays 0.4 above the sidewalk (`CAMERA_FLOOR`), so at −70° it looks up the post
  from beside it. Drags use the same limits (`cameraOffset`, from an orbit `change` listener):
  a drag that dips to the street or over building A comes in, then goes back out to the chosen
  distance once the view is clear. Only scrolling or pinching changes that distance. After a
  drag or zoom both sliders, and the zoom distance, pick up the new view, so nothing jumps back
- dragging does not turn the audio-driven camera off: it pauses while the mouse is held, then
  carries on turning from the dragged view at the same height angle and zoom
- the camera starts over the side street, between buildings D and E, so it is never inside
  a building at the start
- the camera holds still by default. The "Audio-driven camera" toggle (off at start and after
  Reset) orbits it around light A at a speed that follows loudness: still below rms 0.06
  (`CAMERA_SPIN_FROM`; typical music sits ~0.04), then linear up to 0.4 rad/s at 0.35
  (`CAMERA_SPIN_FULL`). Loud music peaks (~0.13) turn it about 5°/s, the test tone's quieter and
  louder sections (0.19 / 0.33) about 10 and 21°/s. When it quietens it stops where it is (no
  return to the default view). The view-angle slider follows it. Over building A's quadrant the
  camera comes in until it is over the sidewalk, so it never enters the light's own corner
  building; the other buildings are out of reach. Off under Reduce motion
- zoom-out limit raised to 20 units, and the camera's far plane to 80
- fog pushed back to 30–70, so buildings stay grey from any orbit instead of fading to black.
  Fog and background share one misty night blue (`#22303d`): they must match, or the streets
  would end in a hard edge where the fog meets the background

## Reduced motion and failure paths

Reduce motion freezes the pigeon's bob and the camera, but the lamps still change colour. Missing Wasm,
missing WebGL2, decode errors and context loss use the host's existing status and error paths.
