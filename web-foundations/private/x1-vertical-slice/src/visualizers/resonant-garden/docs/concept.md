# Concept: Resonant Garden

Status: built through A3, then given a world around it and a wind that travels (2026-12-06, see [The setting](#the-setting)). The garden has its three species and both controls. Numbers marked **Designed** were chosen, not measured; the predictions below were checked: see [A1 evidence](evidence/a1.md) and [A2 evidence](evidence/a2.md).

## Concept statement

A small bed of plants that sound bends like wind. Each register of the music pushes its own species; when the sound stops, every stem swings back to rest at its own pace.

- **Listener:** someone playing a track they already know, on a laptop with headphones or speakers.
- **Musical feature:** energy per register (bass, mid, high) and, above all, what happens *after* it ends.
- **Spatial metaphor:** a garden in a breeze. Heavy reeds answer the bass slowly, light stalks answer the highs quickly.
- **What the listener should notice:** the tail of a sound. A bar-graph equalizer drops to zero the instant the energy does; the garden keeps moving, so a kick drum visibly outlasts a hi-hat and a real silence becomes a still garden.

It is not an equalizer: no stem shows a level. Stems show *displacement with memory*, and three species share one bed so near stems occlude far ones.

## Composition sketch

```text
            camera (3/4 view, orbit allowed)
                      \
                       \            back  ┃ ┃  ┃ ┃ ┃   bass reeds: tall, thick, slow
                        \         middle  │ ││ │ │ ││  mid grasses: medium
                         ▼         front  ╿ ╿ ╿╿ ╿ ╿   high stalks: short, thin, glowing tip
        ─────────────────────────────────────────────  ground disc (receives shadows)
                    wind direction  ───▶  (user control)
```

- One flat ground disc for the bed, the sun as the key light casting shadows, soft fill from sky and ground.
- Around the bed: a rolling meadow of grass and wild flowers, and beyond it a fantasy medieval country. See [The setting](#the-setting).
- Species are planted in three depth bands with seeded jitter, so front stems overlap and occlude back ones from the default camera.
- Reeds are cattails with a brown head and long leaves; grasses are tufts of arching leaves; stalks are thin, arch over and carry a glowing bud.
- Each plant leans from its base as a whole; its curves are modelled, not simulated. Flexing along the stem in the vertex shader is a stretch goal.

## Feature → property → perception

| Audio feature (0–1, from the host) | Rust transformation | Visual property | Intended perception |
| --- | --- | --- | --- |
| `bass` (35–250 Hz energy) | `bend_target` curve, then spring at ~0.8 Hz | Bend angle of the back reeds | Weight: low notes push slowly and keep swaying |
| `mid` (250–2000 Hz) | `bend_target`, spring at ~1.6 Hz | Bend angle of the middle grasses | The body of the melody moving through the bed |
| `high` (2–10 kHz) | `bend_target`, spring at ~3 Hz | Bend angle of the front stalks and emissive intensity of their tips | Sparkle: fast, short-lived shivers |
| `rms` (overall level) | `smooth` with a time constant | Key-light intensity ("daylight"), and the brightness of sky, haze, grass and flowers | Loud passages brighten the scene, quiet ones dim it |
| Every band, over time | None in Rust: the simulation keeps the last few seconds and hands each stem the sound from `distance / 9` seconds ago | When each stem starts to bend | The sound is a wind that enters at one edge and crosses the bed: a gust is seen to travel |
| `rms`, over time and distance | `bend_target`, then `smooth` at 0.2 s, for 32 places along the wind | Lean of the field's grass and flowers, speed and opacity of the drawn streaks, pennants, the windmill's sails, drift of the clouds | The wind is visible in the air and across the whole field, not only in the bed |
| Silence (all features 0) | Springs decay toward rest | Stems return upright and stop | Stillness means silence; no idle animation fakes activity |
| Seek, reset, new track | Host clears spring state | Stems snap to rest, no inherited sway | The picture never shows energy from audio that is no longer playing |

Frequencies and the damping ratio are **Designed**. Bass energy is not a beat: nothing here is called beat detection.

## Rust kernel behaviour

The student-authored kernel is a damped spring per stem, solved in closed form so the result depends on elapsed seconds, not on frame count. Details and the rejected alternative are in [ADR 0004](adr/0004-closed-form-spring.md); the boundary is in [architecture](architecture.md#kernel-contract).

| Case | Required behaviour |
| --- | --- |
| Normal input | Position stays in −2..2 (a target is 0..1 and the spring may overshoot it), velocity stays bounded, output is finite |
| Silence | Position and velocity converge to 0; an exact zero state stays exactly zero |
| Discontinuity (seek, reset, long tab pause) | Host resets state; `delta_seconds` is capped so a stall is not replayed as a jump |
| Hostile input (NaN, ±∞, out of range) | Treated as silence or clamped; never propagates |

## Controls

| Control | Range | Effect |
| --- | --- | --- |
| Resilience | Damping ratio 0.15–0.90 (**Designed**) | Low: the garden lingers and rings. High: it settles almost immediately |
| Wind direction | 0–360°, in steps of 5° | The way the wind blows: which edge of the garden the sound enters by, and the way stems, grass, flowers, pennants and streaks go with it |

Both are labelled range inputs, reachable by keyboard, alongside the host's transport controls (play/pause, seek, gain, loop, reset).

## Reduced motion

With reduced motion on, stems stay upright, the grass and flowers stand at rest, the pennants hang, the sails and clouds stop and the streaks are not drawn. Energy is shown only through tip glow and light intensity, which the host smooths with a time constant of at least 0.6 s. The garden remains readable without spatial movement.

## The setting

Added after the A3 release, at the student's direction: the garden looked like a model on a dark table, and was to become a real place.

- **Ground.** The bed is flat; the meadow around it rolls, gently near the bed and more out in the field, and rises under the castle, the windmill and a ruined tower, and dips into a pond. Grass and patches of wild flowers (poppy, cornflower, buttercup, daisy, foxglove, campion) grow on it, and four fenced plots of wheat.
- **Country.** A castle on its hill, a windmill, a village with a chapel, hamlets and a farm with its barn, wells and haystacks (19 cottages on every side of the bed), a ruined watchtower, a fold of sheep, dry-stone walls, a ring of standing stones, groves of trees, bushes, rocks and mushrooms; behind them hills, snow-topped mountains and a pale moon; above, a sky dome, the sun and clouds. Haze joins the far ground to the sky.
- **Wind.** The sound is the wind. It enters at the upwind edge of the bed and crosses at 9 units a second (**Designed**), so plants upwind bend first. Pale ribbons in the air ride it; the grass and flowers lean as it passes; pennants stream out the way it blows; the windmill's sails turn; the clouds drift.
- **Life.** Added the same day, because the country still looked empty and still. Three flocks of birds circle, over the meadow, round the castle and far out; butterflies sit on the flowers near the bed; smoke stands over every chimney. All of it is the wind again: the birds fly and beat their wings as fast as the wind is strong where they are, the butterflies leave their flowers when it reaches them and settle when it drops, and the smoke bends the way it blows.

What the setting does **not** do: none of it listens to a register. A viewer cannot read bass, mids or highs from the castle or the grass. Only the bed carries the three registers; the setting carries the overall level, as wind and as light. Everything in it rests in silence, like the bed: no idle animation fakes activity. In silence the birds hang where they are with level wings, the butterflies sit folded and the smoke stands straight.

One consequence for the tail. After a pause the sound already in the air keeps crossing the bed, so a plant at the downwind edge is still pushed for up to 0.69 s (the width of the bed, 6.2 units, at 9 units a second) before its spring is left to decay. Seek and Reset clear the wind as they clear the springs.

## The music

The page starts with a piece of its own, "Meadow dance", instead of only the host's test tone, which stays one button away. It is not a recording: `scripts/generate-music.py` computes it, with Python's standard library alone, and the file it writes is in the repository. **Designed:** D Dorian, six eighths to the bar, 24 bars, 36 seconds, made to loop. Its instruments were chosen for the garden's three registers: a drone and a frame drum for the reeds, a plucked string and a pipe for the grasses, jingles and a small bell for the stalks. It begins quietly and adds instruments every eight bars, so that the garden is seen to grow busier with it.

## Predictions to check in the browser

Written before building; results are recorded next to each.

1. **Tail length by species.** With damping ratio 0.25, the decay time constant is `1 / (ζ · 2π · f)`: about 0.80 s for reeds at 0.8 Hz and about 0.21 s for stalks at 3 Hz. Prediction: after pausing on a loud passage, the reeds keep visibly swaying roughly four times longer than the stalks. **Observed in A2:** 3.85 times longer at a 5% threshold (2.34 s against 0.61 s).
2. **Silence.** In the silent section of the test fixture every stem comes to rest and stays there; no residual jitter. **Observed in A1** for one reed; with 160 stems the largest bend 7 s after a pause was 0.00006.
3. **Frame rate.** The same one-second input at 30 Hz and 144 Hz ends in the same state (checked in a Rust test, not by eye). **Holds** in the Rust test.

## Stretch ideas, in order

1. Seeded presets: a control to "regrow" with another seed or stem count. The layout already takes both; the page uses seed 2026 and 160 stems.
2. Curved bending in the vertex shader instead of rigid rotation.
3. A tested onset rule driving a brief gust. Only if it is implemented and tested as an onset rule.
