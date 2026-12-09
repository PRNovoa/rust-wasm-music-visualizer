//! Titania's bass aura, its outward pulses and the forest's musical wind (Task 12e).
//!
//! `Signal` owns one `SceneEffects` inline: four fixed pulse slots, the aura's charge and the
//! wind. A pulse is launched only from an accent `Signal` already permitted (the shared flash
//! cap), so it adds no detector, event list or allocation. The scene draws these numbers: the
//! body shell's scale, the ground ripple's radius (the same ring lights the flora as it
//! passes) and their opacity; the vegetation bends with the wind's phase and strength.

use crate::util::{approach, unit};
use core::f32::consts::TAU;

/// Fixed pulse slots: at most three accents a second, each lasting PULSE_LIFE, fit in four;
/// a fifth replaces the oldest.
pub const PULSES: usize = 4;
/// Outputs: auraScale, auraOpacity, windPhase, windStrength, then pulseScale0..3,
/// pulseRadius0..3, pulseOpacity0..3. signal.rs appends them to OUTPUT.
pub const EFFECTS_LEN: usize = 4 + 3 * PULSES;
/// Seconds a pulse travels and fades (Designed).
pub const PULSE_LIFE: f32 = 1.1;
/// Seconds a pulse takes to reach full brightness: a prompt rise, not a blink (Designed).
pub const PULSE_RISE: f32 = 0.045;
/// The body shell grows from the fitted aura to this many times Titania's bounds (Designed).
pub const SHELL_END: f32 = 2.4;
/// The ground ripple starts outside the rock (metres from the clearing centre) and a full
/// strength one reaches RIPPLE_REACH; a weak one stops at RIPPLE_WEAK of that travel (Designed).
pub const RIPPLE_START: f32 = 1.5;
pub const RIPPLE_REACH: f32 = 6.5;
pub const RIPPLE_WEAK: f32 = 0.45;
/// Brightest pulse and aura (Designed).
pub const PULSE_OPACITY: f32 = 0.35;
pub const AURA_OPACITY: f32 = 0.35;
/// Aura size over Titania's fitted bounds: at rest, and the most the bass adds (Designed).
pub const AURA_REST: f32 = 1.05;
pub const AURA_SWELL: f32 = 0.2;
/// The fixed size with reduced motion: no breathing.
pub const AURA_STILL: f32 = 1.1;
/// The aura's charge: rise and release time constants in seconds (Designed).
pub const CHARGE_RISE: f32 = 0.25;
pub const CHARGE_RELEASE: f32 = 0.9;
/// A voiced passage keeps this share of its mids as a faint aura (Designed).
pub const CHARGE_VOICE: f32 = 0.4;
/// The wind builds in WIND_BUILD s and settles in WIND_RELEASE s, from the slow bass and the
/// atmosphere (the storm the fog follows): sustained energy bends the trees, single hits do
/// not (Designed).
pub const WIND_BUILD: f32 = 0.8;
pub const WIND_RELEASE: f32 = 2.0;
pub const WIND_BASS: f32 = 0.45;
pub const WIND_STORM: f32 = 0.75;
/// The gust phase advances this many radians a second, faster in a strong wind (Designed).
pub const WIND_RATE: f32 = 0.45;
pub const WIND_RATE_STRONG: f32 = 0.9;

#[derive(Clone, Copy, Default)]
struct Pulse {
    /// Seconds since launch; strength 0 means the slot is free.
    age: f32,
    strength: f32,
}

impl Pulse {
    /// 0..1 of its life, eased out: fast at the start, settling at the end.
    fn travel(&self) -> f32 {
        let p = (self.age / PULSE_LIFE).clamp(0.0, 1.0);
        1.0 - (1.0 - p) * (1.0 - p)
    }

    fn opacity(&self) -> f32 {
        let p = (self.age / PULSE_LIFE).clamp(0.0, 1.0);
        let rise = (self.age / PULSE_RISE).clamp(0.0, 1.0);
        PULSE_OPACITY * self.strength * rise * (1.0 - p).powf(1.5)
    }
}

#[derive(Clone, Copy, Default)]
pub struct SceneEffects {
    pulses: [Pulse; PULSES],
    charge: f32,
    wind: f32,
    phase: f32,
}

impl SceneEffects {
    pub fn new() -> Self {
        Self::default()
    }

    /// A jump (seek, loop wrap, reset, new track) puts the pulses out; the aura and the wind
    /// settle on their own so nothing snaps.
    pub fn clear_pulses(&mut self) {
        self.pulses = [Pulse::default(); PULSES];
    }

    /// One frame. `bass` and `voice` are the scene's bass level and mid envelope (0..1),
    /// `atmosphere` the slow storm, `delta` the frame interval (followers cap it), `forward`
    /// the seconds the shown song position moved forward (0 while it holds, as when the audio
    /// buffers, or across a jump; a stall that moves it ages the pulses fully, so none is
    /// replayed late), `launch` the strength of an accent Signal permitted this frame, `swell`
    /// the reduced-motion swell. Reduced motion launches no pulse and holds the wind.
    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        bass: f32,
        voice: f32,
        atmosphere: f32,
        delta: f32,
        forward: f32,
        launch: Option<f32>,
        swell: f32,
        reduced: bool,
    ) -> [f32; EFFECTS_LEN] {
        let forward = if forward.is_finite() {
            forward.max(0.0)
        } else {
            0.0
        };
        for p in self.pulses.iter_mut().filter(|p| p.strength > 0.0) {
            p.age += forward;
            if p.age >= PULSE_LIFE {
                *p = Pulse::default();
            }
        }
        if reduced {
            self.clear_pulses();
        } else if let Some(strength) = launch {
            let strength = unit(strength);
            if strength > 0.0 {
                // The first free slot, or the oldest.
                let pulses = &self.pulses;
                let slot = pulses
                    .iter()
                    .position(|p| p.strength == 0.0)
                    .unwrap_or_else(|| {
                        (0..PULSES)
                            .max_by(|&a, &b| pulses[a].age.total_cmp(&pulses[b].age))
                            .unwrap_or(0)
                    });
                self.pulses[slot] = Pulse { age: 0.0, strength };
            }
        }
        let target = unit(bass).max(CHARGE_VOICE * unit(voice));
        let tau = if target > self.charge {
            CHARGE_RISE
        } else {
            CHARGE_RELEASE
        };
        self.charge = approach(self.charge, target, delta, tau);
        // Reduced motion holds the wind where it is: the vegetation stays still. The gusts
        // move with the song (forward), so they also hold while the audio buffers.
        if !reduced {
            let gust = unit(WIND_BASS * unit(bass) + WIND_STORM * unit(atmosphere));
            let tau = if gust > self.wind {
                WIND_BUILD
            } else {
                WIND_RELEASE
            };
            self.wind = approach(self.wind, gust, delta, tau);
            // Uncapped: a slow frame rate must not slow the gusts (a jump already gives 0).
            self.phase = (self.phase + forward * (WIND_RATE + WIND_RATE_STRONG * self.wind)) % TAU;
        }
        let ring = self
            .pulses
            .iter()
            .fold(0.0f32, |m, p| m.max(p.opacity() / PULSE_OPACITY));
        let mut out = [0.0; EFFECTS_LEN];
        out[0] = if reduced {
            AURA_STILL
        } else {
            AURA_REST + AURA_SWELL * self.charge
        };
        // A hit brightens the aura's edge as its shell leaves; with reduced motion the slow
        // swell does instead.
        let lift = if reduced { unit(swell) } else { ring };
        out[1] = (AURA_OPACITY * (0.45 * self.charge + 0.55 * lift)).min(AURA_OPACITY);
        out[2] = self.phase;
        out[3] = self.wind;
        for (i, p) in self.pulses.iter().enumerate() {
            let t = p.travel();
            let active = p.strength > 0.0;
            out[4 + i] = 1.0 + (SHELL_END - 1.0) * t * (0.6 + 0.4 * p.strength);
            let reach = RIPPLE_START
                + (RIPPLE_REACH - RIPPLE_START) * (RIPPLE_WEAK + (1.0 - RIPPLE_WEAK) * p.strength);
            out[8 + i] = if active {
                RIPPLE_START + (reach - RIPPLE_START) * t
            } else {
                0.0
            };
            out[12 + i] = if active { p.opacity() } else { 0.0 };
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

    /// Run `seconds` at `hz`, launching `launches` (time, strength); every output frame.
    fn run(
        fx: &mut SceneEffects,
        seconds: f32,
        hz: f32,
        bass: f32,
        launches: &[(f32, f32)],
        reduced: bool,
    ) -> Vec<[f32; EFFECTS_LEN]> {
        let dt = 1.0 / hz;
        let frames = (seconds * hz).round() as usize;
        let mut done = vec![false; launches.len()];
        (0..frames)
            .map(|i| {
                let t = i as f32 * dt;
                let mut launch = None;
                for (k, &(at, s)) in launches.iter().enumerate() {
                    if !done[k] && t >= at {
                        done[k] = true;
                        launch = Some(s);
                    }
                }
                fx.step(bass, 0.0, 0.0, dt, dt, launch, 0.0, reduced)
            })
            .collect()
    }

    fn active(o: &[f32; EFFECTS_LEN]) -> usize {
        (0..PULSES)
            .filter(|&i| o[12 + i] > 0.0 || o[8 + i] > 0.0)
            .count()
    }

    #[test]
    fn a_strong_hit_makes_a_bigger_brighter_pulse_than_a_weak_one() {
        let peak = |s: f32| {
            let out = run(&mut SceneEffects::new(), 1.5, 60.0, 0.0, &[(0.1, s)], false);
            let opacity = out.iter().fold(0.0f32, |m, o| m.max(o[12]));
            let radius = out.iter().fold(0.0f32, |m, o| m.max(o[8]));
            let scale = out.iter().fold(0.0f32, |m, o| m.max(o[4]));
            (opacity, radius, scale)
        };
        let (weak, strong) = (peak(0.3), peak(1.0));
        assert!(strong.0 > 2.5 * weak.0, "{weak:?} {strong:?}");
        assert!(strong.1 > weak.1 + 1.5 && strong.1 <= RIPPLE_REACH + 1e-4);
        assert!(strong.2 > weak.2 && strong.2 <= SHELL_END + 1e-4);
        // The ripple starts outside the rock and travels outwards only.
        let out = run(
            &mut SceneEffects::new(),
            1.5,
            60.0,
            0.0,
            &[(0.1, 1.0)],
            false,
        );
        let radii: Vec<f32> = out.iter().map(|o| o[8]).filter(|r| *r > 0.0).collect();
        assert!(radii[0] >= RIPPLE_START && radii.windows(2).all(|w| w[1] >= w[0]));
    }

    #[test]
    fn one_launch_makes_one_pulse_that_rises_promptly_and_ends_after_its_life() {
        let out = run(
            &mut SceneEffects::new(),
            2.0,
            60.0,
            0.0,
            &[(0.5, 0.8)],
            false,
        );
        let lit: Vec<usize> = (0..out.len()).filter(|&i| active(&out[i]) > 0).collect();
        let (first, last) = (lit[0], *lit.last().unwrap());
        assert_eq!(first, 30);
        assert!(
            lit.windows(2).all(|w| w[1] == w[0] + 1),
            "one continuous pulse"
        );
        let life = (last - first + 1) as f32 / 60.0;
        assert!((life - PULSE_LIFE).abs() < 0.03, "{life}");
        let brightest = (first..=last).max_by(|&a, &b| out[a][12].total_cmp(&out[b][12]));
        assert!(brightest.unwrap() - first <= 4, "peak within ~60 ms");
        assert!(active(&out[out.len() - 1]) == 0);
    }

    #[test]
    fn a_full_pool_replaces_the_oldest_pulse() {
        // Five launches 0.2 s apart: the fifth takes the oldest slot.
        let launches: Vec<(f32, f32)> = (0..5).map(|i| (0.1 + 0.2 * i as f32, 0.9)).collect();
        let out = run(&mut SceneEffects::new(), 0.95, 60.0, 0.0, &launches, false);
        assert!(out.iter().all(|o| active(o) <= PULSES));
        let last = out.last().unwrap();
        assert_eq!(active(last), PULSES);
        // The youngest (just launched at 0.9 s) is in the slot the first one held.
        assert!(last[8] < RIPPLE_START + 0.5, "{last:?}");
    }

    #[test]
    fn a_stall_ages_pulses_by_the_real_time_instead_of_replaying_them() {
        let mut fx = SceneEffects::new();
        fx.step(0.0, 0.0, 0.0, DT, DT, Some(1.0), 0.0, false);
        // A 2 s stall: the pulse is over at the next frame.
        let o = fx.step(0.0, 0.0, 0.0, 2.0, 2.0, None, 0.0, false);
        assert_eq!(active(&o), 0);
    }

    #[test]
    fn a_held_song_position_holds_the_pulses_and_the_gusts() {
        // The audio buffers: frames keep coming, the shown position does not move.
        let mut fx = SceneEffects::new();
        fx.step(0.6, 0.0, 0.5, DT, DT, Some(1.0), 0.0, false);
        let a = fx.step(0.6, 0.0, 0.5, DT, DT, None, 0.0, false);
        let mut b = a;
        for _ in 0..120 {
            b = fx.step(0.6, 0.0, 0.5, DT, 0.0, None, 0.0, false);
        }
        assert_eq!((a[2], a[8], a[12]), (b[2], b[8], b[12]));
    }

    #[test]
    fn the_gusts_keep_song_time_at_2_and_60_fps() {
        // Five seconds of calm (no wind strength): the phase moves WIND_RATE x 5 at any rate.
        let travel = |hz: f32| {
            let mut fx = SceneEffects::new();
            let dt = 1.0 / hz;
            let mut total = 0.0;
            let mut last = 0.0;
            for _ in 0..(5.0 * hz) as usize {
                let phase = fx.step(0.0, 0.0, 0.0, dt, dt, None, 0.0, false)[2];
                total += (phase - last).rem_euclid(TAU);
                last = phase;
            }
            total
        };
        assert!(
            (travel(60.0) - WIND_RATE * 5.0).abs() < 0.01,
            "{}",
            travel(60.0)
        );
        assert!((travel(2.0) - travel(60.0)).abs() < 0.01, "{}", travel(2.0));
    }

    #[test]
    fn no_accent_no_pulse_and_silence_releases_the_aura() {
        let out = run(&mut SceneEffects::new(), 3.0, 60.0, 0.8, &[], false);
        assert!(out.iter().all(|o| active(o) == 0));
        let charged = out.last().unwrap()[1];
        assert!(charged > 0.1, "sustained bass charges the aura: {charged}");
        let mut fx = SceneEffects::new();
        run(&mut fx, 3.0, 60.0, 0.8, &[], false);
        let quiet = run(&mut fx, 6.0, 60.0, 0.0, &[], false);
        let o = quiet.last().unwrap();
        assert!(
            o[1] < 0.005 && o[3] < 0.02,
            "silence: aura {} wind {}",
            o[1],
            o[3]
        );
        assert!((o[0] - AURA_REST).abs() < 0.01);
    }

    #[test]
    fn the_wind_builds_with_sustained_energy_and_ignores_single_hits() {
        let mut fx = SceneEffects::new();
        let mut wind = |bass: f32, storm: f32, seconds: f32| {
            let mut o = [0.0; EFFECTS_LEN];
            for _ in 0..(seconds * 60.0) as usize {
                o = fx.step(bass, 0.0, storm, DT, DT, None, 0.0, false);
            }
            o[3]
        };
        assert!(wind(0.0, 0.0, 1.0) < 1e-6);
        // One 50 ms hit barely moves it.
        let hit = wind(1.0, 0.0, 0.05);
        assert!(hit < 0.03, "{hit}");
        let build = wind(0.6, 0.8, 3.0);
        assert!(build > 0.75, "{build}");
        let release = wind(0.0, 0.0, 1.0);
        assert!(
            release > 0.3 && release < build,
            "graceful release {release}"
        );
    }

    #[test]
    fn reduced_motion_launches_nothing_holds_the_wind_and_swells_slowly() {
        let mut fx = SceneEffects::new();
        run(&mut fx, 2.0, 60.0, 0.8, &[(0.2, 1.0)], false);
        let (before, wind) = (fx.phase, fx.wind);
        assert!(wind > 0.3);
        let out = run(&mut fx, 2.0, 60.0, 0.8, &[(0.1, 1.0)], true);
        assert!(
            out.iter().all(|o| active(o) == 0),
            "reduced clears and launches none"
        );
        assert!(out.iter().all(|o| o[2] == before), "phase held");
        assert!(
            out.iter().all(|o| o[3] == wind),
            "strength held: no bending change"
        );
        assert!(out.iter().all(|o| o[0] == AURA_STILL), "no breathing");
        let calm = fx.step(0.0, 0.0, 0.0, DT, DT, None, 0.0, true)[1];
        let swell = fx.step(0.0, 0.0, 0.0, DT, DT, None, 1.0, true)[1];
        assert!(
            swell > calm + 0.1,
            "the swell brightens it: {calm} -> {swell}"
        );
    }

    #[test]
    fn clearing_puts_the_pulses_out_and_keeps_the_aura_and_wind() {
        let mut fx = SceneEffects::new();
        run(&mut fx, 2.0, 60.0, 0.8, &[(1.9, 1.0)], false);
        let (charge, wind) = (fx.charge, fx.wind);
        fx.clear_pulses();
        let o = fx.step(0.8, 0.0, 0.0, DT, DT, None, 0.0, false);
        assert_eq!(active(&o), 0);
        assert!((fx.charge - charge).abs() < 0.02 && (fx.wind - wind).abs() < 0.02);
    }

    #[test]
    fn pulses_last_the_same_seconds_at_30_60_and_144_hz() {
        let life = |hz: f32| {
            let out = run(&mut SceneEffects::new(), 2.0, hz, 0.0, &[(0.5, 0.9)], false);
            let area: f32 = out.iter().map(|o| o[12] / hz).sum();
            let reach = out.iter().fold(0.0f32, |m, o| m.max(o[8]));
            (area, reach)
        };
        let (area, reach) = life(60.0);
        for hz in [30.0, 144.0] {
            let (a, r) = life(hz);
            assert!((a / area - 1.0).abs() < 0.08, "{hz} Hz area {a} vs {area}");
            assert!((r - reach).abs() < 0.15, "{hz} Hz reach {r} vs {reach}");
        }
    }

    #[test]
    fn hostile_input_stays_finite_and_bounded() {
        let mut fx = SceneEffects::new();
        for a in HOSTILE {
            for b in HOSTILE {
                for reduced in [false, true] {
                    let o = fx.step(a, b, a, b, a, Some(b), a, reduced);
                    assert!(within(o[0], 1.0, AURA_REST + AURA_SWELL), "{o:?}");
                    assert!(within(o[1], 0.0, AURA_OPACITY), "{o:?}");
                    assert!(within(o[2], 0.0, TAU) && within(o[3], 0.0, 1.0), "{o:?}");
                    for i in 0..PULSES {
                        assert!(within(o[4 + i], 1.0, SHELL_END), "{o:?}");
                        assert!(within(o[8 + i], 0.0, RIPPLE_REACH), "{o:?}");
                        assert!(within(o[12 + i], 0.0, PULSE_OPACITY), "{o:?}");
                    }
                }
            }
        }
    }
}
