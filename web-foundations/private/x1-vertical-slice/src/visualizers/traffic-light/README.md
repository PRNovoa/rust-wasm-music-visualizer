# Traffic Light

A listening signal. A 3D traffic light lights a lamp for each tone band that is playing:
**bass → red, mids → amber, highs → green**. Tones played together light several lamps at
once, and silence turns every lamp off. The listener starts to notice which registers a song
lives in, and when they enter and leave.

Built on a copy of the X1 / Tidal Orrery host (`x1-vertical-slice/`), which stays unchanged.
This folder is a self-contained app.

## Run and test

From this folder, with Node 22.12+ and Rust with `wasm32-unknown-unknown`:

```sh
npm ci
npm run dev -- --host 127.0.0.1
npx playwright install chromium
npm test        # Rust tests, unit tests, Wasm ABI check, Chromium e2e
```

The 12 s test tone plays bass → mid → high → blend → silence, so the light goes
red → amber → green → (all three) → dark. With `?test=1` in the URL, `orreryTest().values.lamps`
in the console shows the lit lamps as a bitmask: 1 red + 2 amber + 4 green (7 = all, 0 = dark).

## Feature → property → perception

| Feature                            | Visual property                                           | What the listener perceives                                |
| ---------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------- |
| Bass / mid / high bands (Measured) | Which lamps are lit                                       | "The colours tell me which registers are playing"          |
| Silence                            | All lamps dark                                            | Silence is visible as an unlit signal                      |
| Each band vs its own recent peak   | Lit lamp brightness and halo                              | A tone growing stronger burns brighter; a fading tone dims |
| Bass (red lamp)                    | Tree canopies swell up to 15%                             | "The trees breathe with the bass"                          |
| Mids (amber lamp)                  | Windows grow up to 20%                                    | "The buildings breathe with the mids"                      |
| Highs (green lamp)                 | Street lights bend towards the road, up to ~8.6°          | "The lampposts sway with the highs"                        |
| Beat (Computed, `src/rhythm.js`)   | Pedestrian signal flips wait ↔ cross; street lights flare | "The street pulses in time with the music"                 |
| Beat + tempo                       | The pigeon bobs its head once every two beats             | "The pigeon nods along in half time"                       |
| Loudness (optional)                | Audio-driven camera turns faster when louder              | The view drifts around the street with the music           |

All mappings are **Designed**. This is not pitch detection: the host measures three frequency
bands (35–250 Hz, 250–2000 Hz, 2–10 kHz) and the lamps show which of them are playing.

## The Rust kernel (`rust/src/lib.rs`)

- **`select_lamps(previous, bass, mid, high)`** picks the lit lamps. A band counts as playing
  when it is comparable to the loudest band, not above a fixed level, because real music has
  some energy in every band. A dark lamp switches on at 40% of the loudest band and a lit one
  stays on until it drops below 30%, so lamps don't flicker at the edge. Below 0.002 everything
  is dark.
- **`follow_peak`** remembers each band's recent peak (jumps up at once, decays over about 5 s).
  **`relative_level`** gives the band's share of that peak, 0–1, which drives brightness.
- **`smooth`** eases each band towards its new value, using seconds rather than frames.
- All state is passed in by `src/main.js` (no hidden globals) and reset on seek, reset and
  tab-return. Bad input (NaN, infinity, out of range) is cleaned to safe values.

## The scene (`src/visualizers/traffic-light.js`)

- **Four traffic lights**, one per corner of a simple intersection, each facing a different
  road. They share materials, so all four always show the same lamps. Only the main light (A)
  casts coloured light onto the street. A low-poly pigeon sits on top of it.
- **Street:** two roads, zebra crossings, paved sidewalks, rows of grey buildings with framed
  windows and doors, 32 street lights, 32 low-poly trees, a bench, and potted plants (some with
  red flowers) under one window in three..
- Lit lamps also get a soft halo; on a beat the street lights flare (at most about 3 times a
  second, for flash safety).
- Repeated objects (windows, trees, street lights, plants) are drawn as instanced meshes, so the
  whole scene stays under 150 draw calls. `dispose()` frees every resource exactly once.

## Camera (`src/main.js`, `src/camera.js`)

- Starts on light A from the side street. Drag to orbit, scroll to zoom, or use the keyboard:
  **A/D** turn, **W/S** tilt up/down, **Q/E** zoom in/out (hold to keep moving; it eases in and out).
- **View angle** and **Height angle** sliders turn and tilt the camera (height from −70° to 70°).
- The camera never goes inside the main light's corner building or below the street: it moves
  in when they are in the way and back out once the view is clear (`cameraOffset`, unit-tested).
- **Audio-driven camera** (off by default) circles the scene faster when the music is louder,
  and stops where it is when it goes quiet. Dragging pauses it.

## Reduced motion and errors

**Reduce motion** freezes everything that moves (trees, windows, street lights, pigeon, camera)
but the lamps, crossing signal and street-light flares keep following the sound. Missing Wasm,
missing WebGL2, decode errors and context loss use the host's existing status and error paths.

## What changed from the host copy

| File                                     | Change                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `rust/src/lib.rs`                        | + `select_lamps`, `follow_peak`, `relative_level` and tests; − the Orrery mappings |
| `src/main.js`                            | Lamp, peak and crossing state; camera framing and controls; soft shadows           |
| `src/camera.js`                          | New: camera placement limits                                                       |
| `src/visualizers/traffic-light.js`       | New: the whole scene                                                               |
| `index.html`, `public/architecture.html` | Title, labels, mapping table, help, "See how it works" page                        |
| `test/`                                  | Visualizer, camera, Wasm boundary and end-to-end tests for the above               |
