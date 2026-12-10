# Evidence: the setting and the travelling wind

Recorded 2026-12-06, after the A3 release (`v1.0.0`). Everything here was run by the AI assistant, not by the student; see the last section. What was built and why is in the [concept](../concept.md#the-setting); how it works is in the [architecture](../architecture.md#wind-and-setting).

## What changed

The garden stood on a dark disc against a dark page. It now stands in a rolling meadow of grass and wild flowers, in a country with a castle, a windmill, cottages, standing stones, trees, hills, mountains, a sun, a moon and clouds. The sound no longer reaches every plant at once: it crosses the bed as wind, and the wind is drawn.

| Silence | Three registers playing |
| --- | --- |
| ![Nothing moves: pennants hang, sails are still, no streaks](setting-silence.png) | ![Reeds lean, pennants stream to the right, sails have turned](setting-playing.png) |

| Opposite side | Wind direction 90°, seen from the side | Reduced motion, sound playing |
| --- | --- | --- |
| ![The field with poppies and cornflowers, trees and hills behind](setting-back.png) | ![Pennant, reeds and grass all go toward the camera's left](setting-wind-90.png) | ![Plants upright, pennants hanging, sails stopped, no streaks](setting-reduced-motion.png) |

Screenshots: headless Chromium (Playwright 1.65.1) on the laptop's GPU, 1440 × 1000, against the production build, playing a generated file with 100 Hz, 660 Hz and 4.5 kHz sines together. In the first shot the page reads 29 FPS because it was taken less than a second after loading.

## The wind crosses the bed

Designed: the sound enters at the upwind edge of the bed and travels at 9 units a second.

Measured in the browser (`a gust crosses the garden: the reeds upwind bend before the reeds downwind`, `test/e2e/wind.spec.ts`): the three-register file is started, and on every frame the first moment each reed is seen bent by more than 0.03 is noted. The third of the reeds furthest downwind stands 3.16 units further along the wind than the third furthest upwind.

| Wind direction | Downwind third reached later by | Speed that implies |
| --- | --- | --- |
| 0° | 349 ms | 9.1 units a second |
| 180° | −373 ms: the same reeds are now upwind, and move first | 8.5 units a second |

Two runs on 2026-12-06 gave 356 and 349 ms at 0°, 351 and 373 ms at 180°. The measurement ran on the software renderer, where a frame takes about 80 ms, so each arrival is known to the nearest frame and the speeds are no better than ±15%. The order reversing with the direction is the point: it is the wind, not the plants.

`the wind profile handed to the scene rises upwind first and is calm in silence` checks the profile the surroundings read: all zero before Play, above 0.05 at both ends while playing, and back under 0.001 after a pause.

In unit tests (`test/wind.test.ts`, `test/simulation.test.ts`): a gust reaches a stem 6 units downwind two thirds of a second after one at the edge; turning the wind turns which stem is first; the same sequence of frames gives the same bends at any frame rate, because the record of the sound is kept at a fixed 120 samples a second; `reset()` clears the wind with the springs.

One consequence, also in the [concept](../concept.md#the-setting): after a pause the sound already in the air keeps crossing, so the downwind edge of the bed is pushed for up to 0.69 s more before its springs are left to decay. The tail lengths in [A2 evidence](a2.md) were measured before this change, from the moment of the pause, and were not measured again.

## Everything around the bed rests in silence

Each part has a unit test that calm air, an empty gust profile and reduced motion all leave it exactly where it was built:

| Part | Follows the wind by | Test file |
| --- | --- | --- |
| Grass, 2,600 tufts of three blades | Leaning tips, more for taller blades, with a shimmer of 25% | `test/field.test.ts` |
| Wild flowers, 960 in 30 patches | Leaning by the same rule; the head moves in one piece | `test/flowers.test.ts` |
| Streaks, 40 ribbons | Moving at the wind's speed where they are, as visible as it is strong | `test/streaks.test.ts` |
| Pennants, 4 | Hanging in calm, streaming out by 45% of full wind, rippling | `test/pennants.test.ts` |
| Windmill sails | Turning at up to 2.4 radians a second | `test/scenery.test.ts` |
| Clouds | Drifting round the garden | `test/resonant-garden.test.ts` |

The land is a function of place. `test/terrain.test.ts` checks that it is exactly level under the bed, rolls by less than half a unit where the camera can go, by more than a unit out in the field, never steps, and is level again where the hills begin. The grass, the flowers and the meadow are each checked to stand at the height it gives.

## Cost

Machine: laptop, Intel Core i7-1185G7 with Iris Xe graphics (Tiger Lake GT2), Linux, Mesa. Viewport 1440 × 1000, device pixel ratio 1.

| What | Before the setting ([A2](a2.md), [A3](a3.md)) | Now |
| --- | --- | --- |
| Triangles | 17,280 | 118,948: the bed's 17,280 and 101,668 around it |
| Draw calls | 5 | 17 |
| Frame rate on the GPU, three registers playing | 60.0 fps, median 16.7 ms | 60.0 fps over 300 frames, median 16.7 ms, 95th percentile 16.7 ms, slowest 16.8 ms, at full quality |
| Frame rate without a GPU (software renderer) | 20 fps at half the plants | 12.6 fps (79 ms a frame over 6 s) at the lowest step: a quarter of the plants, no grass, flowers or trees |
| The host's own timing test without a GPU, which averages from page load and so includes the seconds before the garden has stepped down | 15.4 fps (A2) | 9.7 and 9.8 fps in two runs |
| Browser suite, locally | 19 tests, 3.8 min | 21 tests, 6.8 and 7.0 min |

Triangles around the bed, counted from the built geometry: the country 50,052 (trees are most of it), grass 23,400, clouds 10,080, meadow 5,760, flowers 5,760, streaks 2,560, sky 2,208, mountains 720, hills 576, sails 424, the rest under 150.

The GPU figure is capped by the display's 60 Hz, so it shows that the setting fits in a frame on this machine, not how much room is left.

**Without a GPU the setting costs.** Parts were hidden one after another at the lowest quality step and the frame time read over 5 s each:

| Still drawn | Frame time |
| --- | --- |
| Everything left at the lowest step (then: 40% of the trees) | 104 ms |
| Without the country | 80 ms |
| and without the clouds | 79 ms |
| and without streaks, pennants and sails | 75 ms |
| and without hills, mountains, moon and sun | 70 ms |
| and without the meadow | 57 ms |
| and without the sky | 44 ms |

The trees were the largest single cost, so the quality steps were changed: they now draw half, then a quarter, then none of the trees, bushes and rocks, and the frame at the lowest step went from 104 ms to 79 ms. What is left is the meadow and the sky, 13 ms each. Both cover the screen where there used to be an empty background, and the garden cannot stop drawing the ground and the sky. So a machine with no usable GPU now gets about 13 frames a second where it had 20. Sound, controls and motion still work; all 21 browser tests pass on that renderer.

## A fuller country, life, music and clocks

Recorded later on 2026-12-06, on the branch `feat/living-country`. The student looked at the published setting and said it was still very empty, near and far, on the ground and in the sky, and that nothing in it lived. The numbers above are those of `v1.1.0` and are left as they were measured; this section is what changed after it.

| Silence | Three registers playing |
| --- | --- |
| ![Birds hang over the castle with level wings, sails still, pennants down](living-silence.png) | ![The page while playing: wind streaks, and the clock line under the readings](living-clocks.png) |

| The farm side | The ruin side | The village side |
| --- | --- | --- |
| ![Barn, fold with sheep, cottages with smoke bending in the wind, a wheat plot](living-farm.png) | ![Ruined tower on its rise, two flocks, sheep, haystacks](living-ruin.png) | ![Chapel and cottages, smoke over the chimneys, a fenced wheat plot, mushrooms, butterflies](living-village.png) |

Screenshots as before: headless Chromium on the laptop's GPU, 1440 × 1000, production build, the three-register file. The clock line in the second reads Δ 0.100 s because taking a screenshot stalls a frame.

### What was added

| Part | Follows the wind by | Test file |
| --- | --- | --- |
| Birds, 24 in three flocks | Flying round their circle and beating their wings, both as fast as the wind is strong where the flock is; gliding in place without it | `test/life.test.ts` |
| Butterflies, 26 | Leaving their flower when the wind reaches a fifth of full strength, wandering within 0.7 units of it, and settling again | `test/life.test.ts` |
| Smoke, six puffs over each of 19 chimneys | Standing straight in calm, leaning downwind more the higher the puff | `test/life.test.ts` |
| Wheat, every third tuft of a field that now has 4,400 | Leaning like the grass, in four fenced plots | `test/field.test.ts` |
| Wild flowers, now 1,408 in 44 patches | As before | `test/flowers.test.ts` |

What stands still: 19 cottages instead of 6, a chapel, a barn, two wells, a ruined tower on a rise of its own, a pond in a hollow, haystacks, a fold, 14 sheep, fences, dry-stone walls round the bed, 11 groves, mushrooms, and 17 clouds at two heights. `test/scenery.test.ts` checks that something built stands in every quarter of the country, that every cottage has a chimney where its smoke begins, and that leaving things out always cuts between two things, never through one. `test/terrain.test.ts` checks the rise and the hollow.

Roads were planned and left out: a flat strip lying on the meadow fights its coarse mesh for depth.

### Cost

Same machine and viewport as above.

| What | `v1.1.0` | Now |
| --- | --- | --- |
| Triangles | 118,948 | 200,816: the bed's 17,280 and 183,536 around it |
| Draw calls | 17 | 19 at full quality, 16 at the lowest step |
| Frame rate on the GPU, three registers playing | 60.0 fps | 60.0 fps over 300 frames, median 16.7 ms, 95th percentile 16.8 ms, slowest 16.8 ms, at full quality |
| Frame on the software renderer at the lowest step, measured the same hour | 86.5 and 103.1 ms (two readings of 5 s) | 88.9 and 100.0 ms (two readings of 5 s), 105.7 ms (6 s, another run) |

Triangles around the bed, counted from the built geometry: the country 101,588 (of which about 8,800 are buildings that are always drawn), grass and wheat 39,600, clouds 12,240, smoke 9,120, flowers 8,448, meadow 5,760, streaks 2,560, sky 2,208, mountains 720, hills 576, sails 424, the rest under 150.

**The 79 ms measured for `v1.1.0` earlier in the day was not reproduced**, for either version: the released code, checked out beside this branch and measured by the same test in the same hour, gave 86.5 and 103.1 ms. The laptop's system was updated and restarted between the two sessions; nothing else is known about the cause. Readings of 5 s differ by about 15 ms from one to the next, so the method cannot tell the two versions apart, and that is the finding: at the lowest step the fuller country costs nothing that can be measured here. Hiding the whole country at that step changed the frame by less than the noise. The reason is that everything alive, the wheat and nearly everything added to the country is dropped with the trees; what stays is 13 more cottages and a few buildings.

The GPU figure is still capped by the display's 60 Hz.

### The music

`scripts/generate-music.py` writes `public/audio/meadow-dance.wav`: 36.000 s, mono, 16 bits, 24 kHz, 1,728,044 bytes. Running it takes 3.6 s here and gives the same file each time (its noise comes from a seeded generator).

The first version was too quiet for the garden. The page's analyser reads a register as the square root of the power in its band, times two; the same sum computed outside the browser, on windows of 1,024 samples every tenth of a second, gave for the first version a mean of 0.05 in the low register, 0.07 in the middle and 0.02 in the high, against 0.19 for each tone of the host's test file. The browser agreed: the low register read 0.03 when the test looked. The piece was peak-normalised, and its peaks are plucked notes and drum strokes, so most of it was far below them. It was changed three ways: a bourdon string with the drum and a drum that rings longer, louder jingles and bell, and a level set by root mean square (0.3) with the peaks rounded off by `tanh` instead of normalising to the peak.

| Register | Mean, first version | Mean now | 90th percentile now | Most now |
| --- | --- | --- | --- | --- |
| Low, 35–250 Hz | 0.051 | 0.111 | 0.216 | 0.336 |
| Middle, 250–2000 Hz | 0.072 | 0.126 (0.074 in bars 1–8, 0.168 in bars 17–24) | 0.198 | 0.230 |
| High, 2–10 kHz | 0.016 | 0.046 | 0.107 | 0.151 |

Mean level by `ffmpeg` (`highpass`, `lowpass`, `volumedetect`): 35–250 Hz −15.6 dB, 250–2000 Hz −15.5 dB, 2–10 kHz −22.4 dB; the whole file −11.8 dB with its highest sample at −0.6 dB. The high register is still the quietest: it has only jingles and a bell, and the stalks answer it in short shakes. A spectrogram of the first version showed the three sections, the drum on every bar and the pipe's tune from 12 s; it was not drawn again.

`test/music.test.ts` checks the file: its format and length, that no bar is silent, that it does not clip, and that the step from its last sample to its first is no larger than the steps inside it, so the loop does not click. In the browser the readings are lower than that sum, because the analyser listens after the gain control, which starts at 70%, and the host smooths what it reads. Played once through on the GPU, 2,167 frames:

| Register | Reading: mean, most | Its plants bend by: mean, most (1 is the full lean) |
| --- | --- | --- |
| Low, reeds | 0.078, 0.119 | 0.259, 0.374 |
| Middle, grasses | 0.087, 0.145 | 0.273, 0.379 |
| High, stalks | 0.032, 0.055 | 0.223, 0.303 |

So the piece keeps every species between a fifth and two fifths of its full lean, about what the host's own test asks of a steady tone (more than 0.2).

`test/e2e/music.spec.ts` plays it in the browser and notes on every frame how far the plants of each register have bent: within 20 s the reeds by more than 0.15, the grasses and the stalks by more than 0.1. The test tone is one click away and the music one click back. The first form of this test asked for readings above thresholds chosen without measuring, and failed on them twice; the thresholds were wrong, not the page.

The tool that wrote the tune cannot hear. The student listened to it in the browser on 2026-12-06 and accepted it ("está bien"); nobody else has judged it.

### The host's clocks

`src/clocks.js` and its four unit tests are the professor's, unchanged. In the browser (`test/e2e/music.spec.ts`): before Play the page says the audio context has not started; after it, track time and context time both advance, and the time that reaches the ear is never ahead of the context's.

## Checks run

For the fuller country, the music and the clocks: `pnpm run check`; unit tests, 121 passing; the whole suite twice on the software renderer, 8.9 and 8.7 min, each time with 22 browser tests passing and the music test failing on its own thresholds as told above; that test was then rewritten and passed, run with the clock test alone. The whole suite was not run again after that locally; CI runs it on the pull request.

For `v1.1.0`: `pnpm run check`; unit tests, 104 passing (45 before); the browser suite, 21 passing on the software renderer, run twice, the second time on the code as committed. A test in `test/e2e/release.spec.ts` was corrected: it compared the geometry count after a lost graphics context with the count before it, which only held while nothing was ever hidden. A new context holds what has been drawn since, so the test now requires no more than before, and exactly the same after three track replacements.

## Not verified

- Nobody has watched the setting in a real browser except through these screenshots, and the student's own look at earlier versions during the session. Whether it helps the listener see the tail of a sound, or distracts from it, is a judgement nobody has made.
- No real weaker device, and no phone: the view was composed for a landscape stage. On a narrow screen the camera stands further back; that framing was not looked at.
- The tail lengths of A2 were not measured again with the travelling wind.
- No memory profile. Nothing is allocated per frame by reading the code, not by measurement.
- No screen reader, as before. The stage is decoration to assistive technology; the setting adds no control and no text, and the axe scan still passes.
- The only music the tool played is the generated piece, which it measured and could not hear. No recorded music was played in any measurement.
- The fuller country was measured and photographed by the tool only from four sides. The student looked at it in the browser on 2026-12-06 and accepted it; no one else has.
