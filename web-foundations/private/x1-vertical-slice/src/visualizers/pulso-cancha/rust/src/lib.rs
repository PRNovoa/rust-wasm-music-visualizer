//! Stateful, deterministic, onset-synchronized basketball dribble, crowd & crossover simulation for
//! "El Pulso de la Cancha" (Web Audio -> Rust/Wasm -> Three.js WebGL2).
//!
//! Separates all four measured spectral features into distinct spatial roles:
//!   - `low_energy` (35-250 Hz) + hysteresis onset rule -> full-stroke dribble & floor shockwave
//!   - `mid_energy` (250-2000 Hz vocals/melody) -> stadium crowd cheer & bleacher wave (`crowd_cheer`)
//!   - `high_energy` (2-10 kHz) -> V-dribble hand crossovers, backboard/rim glow & crowd flashes
//!   - `rms` -> player athletic crouch & overhead arena lighting (`court_glow`)
//!
//! Supports live A/B toggling of `onset_sync` so listeners can compare onset-locked vs free cadence.
//! No browser APIs, heap allocations, external crates, or unsafe memory operations.

use std::cell::Cell;

const MAX_DT: f32 = 0.1;
const MAX_SUBSTEP_DT: f32 = 1.0 / 240.0;
const SILENCE_EPSILON: f32 = 1e-4;
const DEFAULT_DAMPING: f32 = 0.35;
const DEFAULT_CADENCE: f32 = 0.55;

const ONSET_FLUX_THRESHOLD: f32 = 0.14;
const ONSET_MIN_LEVEL: f32 = 0.08;
const ONSET_COOLDOWN_SECONDS: f32 = 0.22;
const ONSET_REARM_RATIO: f32 = 0.68;

/// Sanitize a normalized audio reading into `0.0..=1.0`.
#[inline]
pub fn sanitize_unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

#[inline]
fn sanitize_param(value: f32, default: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        default
    }
}

#[inline]
fn sanitize_dt(dt: f32) -> f32 {
    if dt.is_finite() && dt > 0.0 {
        dt.min(MAX_DT)
    } else {
        0.0
    }
}

#[inline]
fn approach(current: f32, target: f32, rate: f32, dt: f32) -> f32 {
    let alpha = 1.0 - (-rate * dt).exp();
    sanitize_unit(current + (target - current) * alpha)
}

/// Bounded outputs in `[0.0, 1.0]` consumed by the Three.js court & bleachers visualizer.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CourtOutputs {
    pub ball_height: f32,
    pub floor_impact: f32,
    pub player_crouch: f32,
    pub arm_drive: f32,
    pub crossover: f32,
    pub crowd_cheer: f32,
    pub rim_glow: f32,
    pub court_glow: f32,
    pub onset_pulse: f32,
}

impl CourtOutputs {
    pub const ZERO: Self = Self {
        ball_height: 0.0,
        floor_impact: 0.0,
        player_crouch: 0.0,
        arm_drive: 0.0,
        crossover: 0.0,
        crowd_cheer: 0.0,
        rim_glow: 0.0,
        court_glow: 0.0,
        onset_pulse: 0.0,
    };

    pub fn as_array(&self) -> [f32; 9] {
        [
            self.ball_height,
            self.floor_impact,
            self.player_crouch,
            self.arm_drive,
            self.crossover,
            self.crowd_cheer,
            self.rim_glow,
            self.court_glow,
            self.onset_pulse,
        ]
    }
}

/// Deterministic onset-locked basketball dribble, crowd cheer, and crossover state machine.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CourtPulseSim {
    dribble_gate: f32,
    drive_energy: f32,
    mid_envelope: f32,
    rms_envelope: f32,
    rim_spark: f32,
    low_avg: f32,
    rms_avg: f32,
    phase: f32,
    beat_hz: f32,
    onset_bpm: f32,
    since_beat: f32,
    onset_cooldown: f32,
    onset_armed: bool,
    onset_peak: f32,
    onset_count: u32,
    onset_pulse: f32,
    floor_impact: f32,
    arm_push: f32,
    crossover_target: f32,
    crossover_pos: f32,
    crossover_charge: f32,
    outputs: CourtOutputs,
}

impl Default for CourtPulseSim {
    fn default() -> Self {
        Self::new()
    }
}

impl CourtPulseSim {
    pub const fn new() -> Self {
        Self {
            dribble_gate: 0.0,
            drive_energy: 0.0,
            mid_envelope: 0.0,
            rms_envelope: 0.0,
            rim_spark: 0.0,
            low_avg: 0.0,
            rms_avg: 0.0,
            phase: 0.0,
            beat_hz: 0.0,
            onset_bpm: 0.0,
            since_beat: 0.0,
            onset_cooldown: 0.0,
            onset_armed: true,
            onset_peak: 0.0,
            onset_count: 0,
            onset_pulse: 0.0,
            floor_impact: 0.0,
            arm_push: 0.0,
            crossover_target: 0.0,
            crossover_pos: 0.0,
            crossover_charge: 0.0,
            outputs: CourtOutputs::ZERO,
        }
    }

    /// Deterministically clear all kinematic, onset, crowd, and envelope states (used on seek/reset).
    pub fn reset(&mut self) {
        *self = Self::new();
    }

    pub const fn outputs(&self) -> CourtOutputs {
        self.outputs
    }

    pub const fn onset_count(&self) -> u32 {
        self.onset_count
    }

    pub const fn onset_bpm(&self) -> f32 {
        self.onset_bpm
    }

    /// Backwards-compatible 6-parameter step (`mid_energy = 0.0`, `onset_sync = true`).
    pub fn step(
        &mut self,
        rms: f32,
        low_energy: f32,
        high_energy: f32,
        dt: f32,
        damping: f32,
        cadence: f32,
    ) -> CourtOutputs {
        self.step_full(
            rms,
            low_energy,
            0.0,
            high_energy,
            dt,
            damping,
            cadence,
            true,
        )
    }

    /// Full 4-band + A/B `onset_sync` physics step returning bounded `[0.0, 1.0]` outputs.
    #[allow(clippy::too_many_arguments)]
    pub fn step_full(
        &mut self,
        rms: f32,
        low_energy: f32,
        mid_energy: f32,
        high_energy: f32,
        dt: f32,
        damping: f32,
        cadence: f32,
        onset_sync: bool,
    ) -> CourtOutputs {
        let rms_clean = sanitize_unit(rms);
        let low_clean = sanitize_unit(low_energy);
        let mid_clean = sanitize_unit(mid_energy);
        let high_clean = sanitize_unit(high_energy);
        let dt_clean = sanitize_dt(dt);
        let damp = sanitize_param(damping, DEFAULT_DAMPING);
        let tempo = sanitize_param(cadence, DEFAULT_CADENCE);

        if dt_clean == 0.0 {
            return self.outputs;
        }

        let active_signal =
            rms_clean > 0.002 || low_clean > 0.002 || mid_clean > 0.002 || high_clean > 0.002;
        let substeps = ((dt_clean / MAX_SUBSTEP_DT).ceil() as usize).clamp(1, 32);
        let h = dt_clean / (substeps as f32);

        let decay_rate = 1.30 + damp * 4.80;
        let attack_rate = 12.0 + tempo * 8.0;
        let base_hz = 1.15 + tempo * 1.95;

        let gate_target = if active_signal {
            sanitize_unit(
                (rms_clean * 16.0 + low_clean * 18.0 + mid_clean * 12.0 + high_clean * 10.0)
                    .min(1.0),
            )
        } else {
            0.0
        };
        let bass_drive = sanitize_unit(low_clean * 0.85 + rms_clean * 0.28);
        let mid_drive = sanitize_unit(mid_clean * 0.88 + rms_clean * 0.16);
        let treble_drive = sanitize_unit(high_clean * 2.15 + high_clean.sqrt() * 0.35);

        for _ in 0..substeps {
            // 1. Hysteresis-armed spectral flux onset rule (prevents sustained-tone false triggers)
            let low_flux = (low_clean - self.low_avg).max(0.0);
            let rms_flux = (rms_clean - self.rms_avg).max(0.0);
            self.low_avg = approach(self.low_avg, low_clean, 4.2, h);
            self.rms_avg = approach(self.rms_avg, rms_clean, 4.2, h);

            self.since_beat = (self.since_beat + h).min(4.0);
            self.onset_cooldown = (self.onset_cooldown - h).max(0.0);
            self.onset_pulse = approach(self.onset_pulse, 0.0, 9.5, h);

            if !self.onset_armed {
                self.onset_peak = self.onset_peak.max(low_clean);
                if low_clean < (self.onset_peak * ONSET_REARM_RATIO).max(0.04) {
                    self.onset_armed = true;
                    self.onset_peak = low_clean;
                }
            }

            let onset = sanitize_unit(low_flux * 3.6 + rms_flux * 2.2);

            // 2. Smooth monotonic energy envelopes across Low / Mid / High / RMS
            let gate_rate = if gate_target > self.dribble_gate {
                15.0
            } else {
                decay_rate * 0.95
            };
            self.dribble_gate = approach(self.dribble_gate, gate_target, gate_rate, h);

            let drive_rate = if bass_drive > self.drive_energy {
                attack_rate
            } else {
                decay_rate
            };
            self.drive_energy = approach(self.drive_energy, bass_drive, drive_rate, h);

            let mid_rate = if mid_drive > self.mid_envelope {
                8.8
            } else {
                decay_rate * 0.88
            };
            self.mid_envelope = approach(self.mid_envelope, mid_drive, mid_rate, h);

            let rms_rate = if rms_clean > self.rms_envelope {
                7.5
            } else {
                decay_rate * 0.90
            };
            self.rms_envelope = approach(self.rms_envelope, rms_clean, rms_rate, h);

            let spark_rate = if treble_drive > self.rim_spark {
                16.5
            } else {
                decay_rate * 1.28
            };
            self.rim_spark = approach(self.rim_spark, treble_drive, spark_rate, h);

            // 3. Onset validation & optional A/B phase synchronization (`onset_sync`)
            self.floor_impact = approach(self.floor_impact, 0.0, decay_rate * 1.75, h);

            let mut phase_pull = 1.0;
            let is_valid_onset = active_signal
                && self.onset_armed
                && self.onset_cooldown <= 0.0
                && low_clean >= ONSET_MIN_LEVEL
                && onset >= ONSET_FLUX_THRESHOLD;

            if is_valid_onset {
                self.onset_count = self.onset_count.saturating_add(1);
                self.onset_armed = false;
                self.onset_peak = low_clean;
                self.onset_pulse = 1.0;

                if self.since_beat >= 0.26 && self.since_beat <= 1.25 {
                    let raw_bpm = (60.0 / self.since_beat).clamp(48.0, 225.0);
                    self.onset_bpm = if self.onset_bpm > 10.0 {
                        self.onset_bpm * 0.62 + raw_bpm * 0.38
                    } else {
                        raw_bpm
                    };

                    let detected_hz = (1.0 / self.since_beat).clamp(0.9, 3.6);
                    let blended = detected_hz * (0.55 + tempo * 0.65);
                    self.beat_hz = if self.beat_hz > 0.1 {
                        self.beat_hz * 0.65 + blended * 0.35
                    } else {
                        blended
                    };
                }
                self.since_beat = 0.0;
                self.onset_cooldown = ONSET_COOLDOWN_SECONDS;

                if onset_sync && self.phase > 0.50 && self.phase < 0.96 {
                    phase_pull = 1.72;
                }
            }

            if !active_signal || self.since_beat > 1.5 {
                self.beat_hz *= (1.0 - 1.5 * h).max(0.0);
                if !active_signal {
                    self.onset_bpm *= (1.0 - 2.0 * h).max(0.0);
                }
            }

            let target_hz = if onset_sync && self.beat_hz > 0.4 {
                base_hz * 0.42 + self.beat_hz * 0.58
            } else {
                base_hz + self.drive_energy * 0.42
            };

            if self.dribble_gate > 0.002 {
                let prev_phase = self.phase;
                let stroke_asymmetry = if self.phase >= 0.5 { 1.14 } else { 0.89 };
                self.phase += target_hz * stroke_asymmetry * phase_pull * h;

                if prev_phase < 0.50
                    && self.phase >= 0.50
                    && self.crossover_charge >= 1.0
                    && active_signal
                {
                    self.crossover_target = if self.crossover_target < 0.5 {
                        1.0
                    } else {
                        0.0
                    };
                    self.crossover_charge = 0.0;
                }

                if self.phase >= 1.0 {
                    self.phase %= 1.0;
                    if active_signal || self.dribble_gate > 0.06 {
                        let hit = sanitize_unit(
                            0.42 * self.dribble_gate + self.drive_energy * 0.58 + onset * 0.25,
                        );
                        self.floor_impact = self.floor_impact.max(hit);
                    }
                }
            } else {
                self.phase = 0.0;
            }

            // 4. Crossover charge & smooth diagonal hand-to-hand travel
            if active_signal {
                let onset_boost = if onset_sync && is_valid_onset {
                    0.35
                } else {
                    0.0
                };
                let charge_rate = high_clean * 4.4 + self.drive_energy * 0.45;
                self.crossover_charge =
                    (self.crossover_charge + charge_rate * h + onset_boost).min(1.4);
            } else {
                self.crossover_charge = approach(self.crossover_charge, 0.0, decay_rate, h);
                if self.dribble_gate < 0.08 {
                    self.crossover_target = 0.0;
                }
            }
            let cross_rate = if active_signal {
                (target_hz * 3.4).max(4.6)
            } else {
                decay_rate * 1.2
            };
            self.crossover_pos = approach(self.crossover_pos, self.crossover_target, cross_rate, h);

            // 5. Biomechanical arm push
            let push_wave = if self.phase >= 0.46 && self.phase <= 0.88 {
                let u = (self.phase - 0.46) / 0.42;
                (u * core::f32::consts::PI).sin()
            } else {
                0.0
            };
            let arm_target =
                sanitize_unit(push_wave * self.dribble_gate * (0.62 + self.drive_energy * 0.38));
            self.arm_push = approach(self.arm_push, arm_target, 20.0, h);
        }

        let parabola = (4.0 * self.phase * (1.0 - self.phase)).clamp(0.0, 1.0);
        let mut ball_height = sanitize_unit(parabola * self.dribble_gate);

        // Clean sub-epsilon snap during prolonged silence
        if !active_signal {
            for state in [
                &mut self.dribble_gate,
                &mut self.drive_energy,
                &mut self.mid_envelope,
                &mut self.rms_envelope,
                &mut self.rim_spark,
                &mut self.low_avg,
                &mut self.rms_avg,
                &mut self.onset_pulse,
                &mut self.floor_impact,
                &mut self.arm_push,
                &mut self.crossover_pos,
                &mut self.crossover_charge,
            ] {
                if *state < SILENCE_EPSILON {
                    *state = 0.0;
                }
            }
            if self.onset_bpm < 1.0 {
                self.onset_bpm = 0.0;
            }
            if self.dribble_gate == 0.0 {
                self.phase = 0.0;
                self.beat_hz = 0.0;
                self.onset_bpm = 0.0;
                self.onset_armed = true;
                self.onset_peak = 0.0;
                ball_height = 0.0;
            }
        }

        let crossover_mid = 4.0 * self.crossover_pos * (1.0 - self.crossover_pos);
        let bounce_pump = (1.0 - parabola) * self.dribble_gate * (0.14 + self.drive_energy * 0.22);
        let player_crouch = sanitize_unit(
            self.rms_envelope * 0.52
                + self.drive_energy * 0.24
                + bounce_pump
                + crossover_mid * self.dribble_gate * 0.16,
        );
        // Dedicated mid-band crowd cheer output (vocals/melody lift the grandstands!)
        let crowd_cheer = sanitize_unit(self.mid_envelope * 0.86 + self.rms_envelope * 0.22);
        let rim_glow =
            sanitize_unit(self.rim_spark * 0.88 + self.rim_spark * self.drive_energy * 0.20);
        let court_glow = sanitize_unit(
            self.drive_energy * 0.38
                + self.mid_envelope * 0.18
                + self.rms_envelope * 0.28
                + self.rim_spark * 0.20,
        );

        self.outputs = CourtOutputs {
            ball_height,
            floor_impact: self.floor_impact,
            player_crouch,
            arm_drive: self.arm_push,
            crossover: self.crossover_pos,
            crowd_cheer,
            rim_glow,
            court_glow,
            onset_pulse: self.onset_pulse,
        };
        self.outputs
    }
}

thread_local! {
    static SIM: Cell<CourtPulseSim> = const { Cell::new(CourtPulseSim::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_reset() {
    SIM.with(|cell| {
        let mut sim = cell.get();
        sim.reset();
        cell.set(sim);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_step(
    rms: f32,
    low_energy: f32,
    high_energy: f32,
    dt: f32,
    damping: f32,
    cadence: f32,
) -> f32 {
    SIM.with(|cell| {
        let mut sim = cell.get();
        let out = sim.step(rms, low_energy, high_energy, dt, damping, cadence);
        cell.set(sim);
        out.court_glow
    })
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sim_step_full(
    rms: f32,
    low_energy: f32,
    mid_energy: f32,
    high_energy: f32,
    dt: f32,
    damping: f32,
    cadence: f32,
    onset_sync: u32,
) -> f32 {
    SIM.with(|cell| {
        let mut sim = cell.get();
        let out = sim.step_full(
            rms,
            low_energy,
            mid_energy,
            high_energy,
            dt,
            damping,
            cadence,
            onset_sync != 0,
        );
        cell.set(sim);
        out.court_glow
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_ball_height() -> f32 {
    SIM.with(|cell| cell.get().outputs().ball_height)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_floor_impact() -> f32 {
    SIM.with(|cell| cell.get().outputs().floor_impact)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_player_crouch() -> f32 {
    SIM.with(|cell| cell.get().outputs().player_crouch)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_arm_drive() -> f32 {
    SIM.with(|cell| cell.get().outputs().arm_drive)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_crossover() -> f32 {
    SIM.with(|cell| cell.get().outputs().crossover)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_crowd_cheer() -> f32 {
    SIM.with(|cell| cell.get().outputs().crowd_cheer)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_rim_glow() -> f32 {
    SIM.with(|cell| cell.get().outputs().rim_glow)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_court_glow() -> f32 {
    SIM.with(|cell| cell.get().outputs().court_glow)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_onset_pulse() -> f32 {
    SIM.with(|cell| cell.get().outputs().onset_pulse)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_onset_count() -> u32 {
    SIM.with(|cell| cell.get().onset_count())
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_onset_bpm() -> f32 {
    SIM.with(|cell| cell.get().onset_bpm())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_all_bounded(out: CourtOutputs) {
        for value in out.as_array() {
            assert!(
                value.is_finite() && (0.0..=1.0).contains(&value),
                "output out of [0, 1]: {value:?} in {out:?}"
            );
        }
    }

    #[test]
    fn full_hand_to_floor_dribble_reaches_hand_and_floor_even_on_soft_music() {
        let mut sim = CourtPulseSim::new();
        let dt = 1.0 / 60.0;

        let first = sim.step(0.65, 0.90, 0.0, dt, 0.25, 0.55);
        assert_all_bounded(first);
        assert!(first.ball_height > 0.0);
        assert_eq!(first.rim_glow, 0.0);

        sim.reset();
        let mut soft_max = 0.0f32;
        let mut soft_min_after_apex = 1.0f32;
        let mut reached_apex = false;
        for _ in 0..120 {
            let out = sim.step(0.05, 0.04, 0.01, dt, 0.35, 0.55);
            assert_all_bounded(out);
            soft_max = soft_max.max(out.ball_height);
            if out.ball_height > 0.92 {
                reached_apex = true;
            }
            if reached_apex {
                soft_min_after_apex = soft_min_after_apex.min(out.ball_height);
            }
        }
        assert!(soft_max > 0.92);
        assert!(soft_min_after_apex < 0.06);

        let count_bounces = |cadence: f32| {
            let mut s = CourtPulseSim::new();
            let mut impacts = 0usize;
            let mut prev = 0.0;
            for _ in 0..180 {
                let o = s.step(0.6, 0.85, 0.0, dt, 0.3, cadence);
                if o.floor_impact > prev + 0.10 {
                    impacts += 1;
                }
                prev = o.floor_impact;
            }
            impacts
        };
        assert!(count_bounces(0.95) > count_bounces(0.05));
    }

    #[test]
    fn mid_band_drives_crowd_cheer_independently_and_onset_sync_toggle_alters_phase() {
        let mut sim = CourtPulseSim::new();
        let dt = 1.0 / 60.0;

        // Pure mid-band signal (vocals/guitars, 250-2000 Hz) lifts `crowd_cheer` without treble `rim_glow`
        for _ in 0..45 {
            let out = sim.step_full(0.25, 0.0, 0.88, 0.0, dt, 0.35, 0.55, true);
            assert_all_bounded(out);
        }
        assert!(
            sim.outputs().crowd_cheer > 0.55,
            "mid_energy must lift crowd_cheer: {}",
            sim.outputs().crowd_cheer
        );
        assert_eq!(sim.outputs().rim_glow, 0.0);

        // Live A/B comparison: same off-phase kick train with `onset_sync = true` vs `false`
        let mut synced = CourtPulseSim::new();
        let mut unsynced = CourtPulseSim::new();
        for step in 0..150 {
            let t = (step as f32) * dt;
            let within = t % 0.46;
            let kick = (0.92 * (-within * 13.0).exp()).clamp(0.0, 1.0);
            synced.step_full(kick * 0.7, kick, 0.3, 0.1, dt, 0.35, 0.30, true);
            unsynced.step_full(kick * 0.7, kick, 0.3, 0.1, dt, 0.35, 0.30, false);
        }
        assert_eq!(synced.onset_count(), unsynced.onset_count());
        assert!(synced.onset_bpm() > 100.0 && synced.onset_bpm() < 160.0);
        assert!(
            (synced.outputs().ball_height - unsynced.outputs().ball_height).abs() > 0.02,
            "onset_sync toggle must alter dribble phase alignment"
        );
    }

    #[test]
    fn onset_detector_distinguishes_periodic_kicks_from_sustained_bass_and_silence() {
        let mut sim = CourtPulseSim::new();
        for _ in 0..180 {
            sim.step(0.0, 0.0, 0.0, 1.0 / 60.0, 0.35, 0.55);
        }
        assert_eq!(sim.onset_count(), 0);

        // Sustained flat bass note (4 s) -> 1 initial onset, and onset_pulse decays back to < 0.01
        sim.reset();
        for _ in 0..240 {
            sim.step(0.55, 0.85, 0.0, 1.0 / 60.0, 0.35, 0.55);
        }
        assert_eq!(sim.onset_count(), 1);
        assert!(
            sim.outputs().onset_pulse < 0.01,
            "onset LED pulse must turn off during sustained flat bass"
        );

        for &fps in &[30usize, 60, 144] {
            let mut kick_sim = CourtPulseSim::new();
            let dt = 1.0 / (fps as f32);
            for step in 0..(3 * fps) {
                let t = (step as f32) * dt;
                let within_beat = t % 0.50;
                let kick_env = (0.90 * (-within_beat * 12.0).exp()).clamp(0.0, 1.0);
                kick_sim.step(kick_env * 0.7, kick_env, 0.05, dt, 0.35, 0.55);
            }
            assert_eq!(kick_sim.onset_count(), 6);
        }
    }

    #[test]
    fn frame_rate_invariance_agrees_between_30hz_and_144hz() {
        let run_at_fps = |fps: usize| {
            let mut sim = CourtPulseSim::new();
            let dt = 1.0 / (fps as f32);
            for _ in 0..fps {
                sim.step_full(0.60, 0.80, 0.55, 0.45, dt, 0.35, 0.55, true);
            }
            sim.outputs()
        };

        let out_30 = run_at_fps(30);
        let out_144 = run_at_fps(144);
        assert!((out_30.court_glow - out_144.court_glow).abs() < 0.015);
        assert!((out_30.crowd_cheer - out_144.crowd_cheer).abs() < 0.015);
        assert!((out_30.rim_glow - out_144.rim_glow).abs() < 0.015);
        assert!((out_30.ball_height - out_144.ball_height).abs() < 0.04);
    }

    #[test]
    fn prolonged_silence_decays_smoothly_to_exact_zero_without_drift() {
        let mut sim = CourtPulseSim::new();
        for _ in 0..90 {
            assert_all_bounded(sim.step_full(0.8, 0.9, 0.7, 0.75, 1.0 / 60.0, 0.35, 0.6, true));
        }
        let energized = sim.outputs();
        assert!(energized.court_glow > 0.4 && energized.crowd_cheer > 0.4);

        let mut prev_glow = energized.court_glow;
        for _ in 0..600 {
            let out = sim.step_full(0.0, 0.0, 0.0, 0.0, 1.0 / 60.0, 0.35, 0.6, true);
            assert_all_bounded(out);
            assert!(out.court_glow <= prev_glow + 1e-6);
            prev_glow = out.court_glow;
        }

        assert_eq!(sim.outputs(), CourtOutputs::ZERO);
        assert_eq!(sim.onset_bpm(), 0.0);
    }

    #[test]
    fn hostile_and_invalid_inputs_stay_finite_and_within_unit_bounds() {
        let hostile_values = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -100.0,
            -0.001,
            0.0,
            0.5,
            1.0,
            1.5,
            1000.0,
        ];
        let hostile_dts = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -5.0,
            0.0,
            1.0 / 60.0,
            100.0,
        ];

        let mut sim = CourtPulseSim::new();
        for &rms in &hostile_values {
            for &low in &hostile_values {
                for &high in &[f32::NAN, -10.0, 0.0, 1.0, f32::INFINITY] {
                    for &dt in &hostile_dts {
                        let out = sim.step_full(
                            rms,
                            low,
                            f32::NAN,
                            high,
                            dt,
                            f32::NAN,
                            f32::INFINITY,
                            true,
                        );
                        assert_all_bounded(out);
                    }
                }
            }
        }

        sim.reset();
        let before = sim.step(0.7, 0.8, 0.6, 0.016, 0.3, 0.5);
        let frozen = sim.step(1.0, 1.0, 1.0, 0.0, 0.3, 0.5);
        assert_eq!(before, frozen);
    }

    #[test]
    fn reset_restores_bit_identical_deterministic_replay() {
        let sequence = [
            (0.45, 0.80, 0.40, 0.15, 0.016),
            (0.60, 0.95, 0.55, 0.20, 0.016),
            (0.30, 0.25, 0.75, 0.85, 0.020),
            (0.00, 0.00, 0.00, 0.00, 0.016),
            (0.75, 0.65, 0.80, 0.90, 0.016),
        ];

        let mut sim = CourtPulseSim::new();
        let first_run: Vec<CourtOutputs> = sequence
            .iter()
            .map(|&(r, l, m, h, dt)| sim.step_full(r, l, m, h, dt, 0.4, 0.65, true))
            .collect();

        sim.step_full(1.0, 1.0, 1.0, 1.0, 100.0, 0.0, 1.0, false);
        sim.step_full(f32::NAN, f32::INFINITY, -3.0, -5.0, 0.05, 0.9, 0.1, true);
        sim.reset();
        assert_eq!(sim.outputs(), CourtOutputs::ZERO);
        assert_eq!(sim.onset_count(), 0);

        let second_run: Vec<CourtOutputs> = sequence
            .iter()
            .map(|&(r, l, m, h, dt)| sim.step_full(r, l, m, h, dt, 0.4, 0.65, true))
            .collect();

        assert_eq!(first_run, second_run);

        sim_reset();
        for ((r, l, m, h, dt), expected) in sequence.into_iter().zip(first_run) {
            let glow = sim_step_full(r, l, m, h, dt, 0.4, 0.65, 1);
            assert_eq!(glow, expected.court_glow);
            assert_eq!(sim_ball_height(), expected.ball_height);
            assert_eq!(sim_floor_impact(), expected.floor_impact);
            assert_eq!(sim_player_crouch(), expected.player_crouch);
            assert_eq!(sim_arm_drive(), expected.arm_drive);
            assert_eq!(sim_crossover(), expected.crossover);
            assert_eq!(sim_crowd_cheer(), expected.crowd_cheer);
            assert_eq!(sim_rim_glow(), expected.rim_glow);
            assert_eq!(sim_court_glow(), expected.court_glow);
            assert_eq!(sim_onset_pulse(), expected.onset_pulse);
        }
    }
}
