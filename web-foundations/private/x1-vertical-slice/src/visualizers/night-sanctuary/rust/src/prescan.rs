//! Whole-song pre-scan. Before Play, JS decodes the file and pushes its mono samples here in
//! slices. The scan runs the same analysis as playback (the offline AnalyserNode equivalent of
//! tools/offline/analyser.mjs: fftSize 2048, Blackman window, |X|/N in dB, one frame per 1/60 s
//! of media time) and the same `Signal`, then derives the song's own levels, its storm-tension
//! range, a beat grid and the cue timeline (cues.rs). `signal_song` and `signal_cues` hand them
//! to the playing `Signal`.
//! Its buffers are allocated once per song (`prescan_new`, sized for the song); the frames and
//! scratch buffers are dropped when the scan finishes and only the SONG values and the timeline
//! stay until `prescan_free`.

use crate::cues;
use crate::envelopes::{intensity, tension};
use crate::features::{TOP_HZ, features_from_power};
use crate::mappings::LIGHTNING_TENSION;
use crate::signal::{OUTPUT, SCENE_GAIN, Signal, TUNED_GAIN, WAVEFORM_LEN};
use crate::tempo::{ACCENT_MARGIN, GRID_ALIGN, GRID_WINDOW, Grid, PERIOD_MAX, PERIOD_MIN};
use crate::util::unit;
use core::f64::consts::TAU;

/// Samples JS writes per `prescan_push`.
pub const SLICE: usize = 65536;
/// Analysis frames per second of media time (the browser's frame rate the app assumes).
pub const FPS: f64 = 60.0;
/// Sample rates the scan accepts (Hz).
const RATE_MIN: f32 = 8000.0;
const RATE_MAX: f32 = 384_000.0;
/// Percentiles of the voiced frames that set a band's quiet floor and its loud level: the
/// floor maps to 0 and the loud level to 1, so the top 2 % saturates (Designed).
const QUIET: f32 = 0.10;
const LOUD: f32 = 0.98;
/// A band whose loud level is this close to its floor is noise: it keeps the default gain.
const MIN_RANGE: f32 = 0.005;
/// Lightning fires at the song's own top 5 % of storm tension, never above the fixed rule.
const PEAK: f32 = 0.95;
const LIGHTNING_MIN: f32 = 0.05;
/// Magnitudes are compressed as ln(1 + COMPRESS * |X|/N) before the spectral flux, so quiet
/// instruments count as well as loud ones (Designed).
const COMPRESS: f64 = 1000.0;
/// The flux minus its 1 s moving mean (in frames), clipped at 0: only rises above the local
/// level count as attacks.
const DETREND: usize = 60;
/// Tempo prior: log-Gaussian over BPM around PRIOR_BPM, PRIOR_OCTAVES wide (as in Ellis 2007,
/// "Beat tracking by dynamic programming"). It settles octave doubt toward a moderate tempo.
const PRIOR_BPM: f64 = 120.0;
const PRIOR_OCTAVES: f64 = 1.0;
/// The period search: ± this fraction around the autocorrelation's lag, coarse then fine.
const SEARCH: f64 = 0.03;
const SEARCH_STEPS: usize = 120;
/// A grid needs this much music (seconds) and must put at least FIT_MIN times the chance share
/// of the flux within GRID_WINDOW of its beats; FIT_FULL times chance is a fit of 1.
const GRID_SECONDS: f64 = 8.0;
const FIT_MIN: f64 = 2.0;
const FIT_FULL: f64 = 3.0;
/// Twice the tempo wins when the flux on the off-beats it adds is at least this fraction of the
/// flux on the found beats: the off-beats are played like beats, so they are beats.
const DOUBLE: f64 = 0.4;
/// Frames after a beat over which its accent (peak bass) is measured: 80 ms, as in Tempo.
const ACCENT_FRAMES: usize = 5;
/// The flux peaks a frame or two after an attack, later than the strike detector fires. Strikes
/// within GRID_ALIGN s of a beat move the grid by their median error, if there are ALIGN_MIN.
const ALIGN_MIN: usize = 8;

/// Song output order, for JS and the evidence tools. `period`, `offset`, `fit` and
/// `downbeatConfidence` are 0 without a grid; `onsets` counts the scan's strikes. The scan runs
/// in a worker with its own Wasm instance: the page copies these values into the playing
/// signal (`signal_song_input`), and `Song::from_values` reads them back.
pub const SONG: [&str; 14] = [
    "bassFloor",
    "bassGain",
    "midFloor",
    "midGain",
    "highFloor",
    "highGain",
    "lightning",
    "period",
    "offset",
    "fit",
    "downbeatConfidence",
    "onsets",
    "frames",
    "scanGain",
];
pub const SONG_LEN: usize = SONG.len();

/// What a scan knows about one song. `Signal` maps a band as
/// `unit((feature * ratio - floor) * gain)`, where `ratio` is the scan gain over the playback gain.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Song {
    pub floor: [f32; 3],
    pub gain: [f32; 3],
    /// The playback gain the scan applied: features scale with it.
    pub scan_gain: f32,
    /// Storm tension a strike needs for lightning.
    pub lightning: f32,
    pub grid: Option<Grid>,
}

impl Song {
    /// No scan: the fixed scene gains and the fixed lightning rule; scan gain 0 means the
    /// features are used at the playback gain as they are.
    pub const DEFAULT: Song = Song {
        floor: [0.0; 3],
        gain: SCENE_GAIN,
        scan_gain: 0.0,
        lightning: LIGHTNING_TENSION,
        grid: None,
    };

    /// A song from its SONG values, as the page copied them from the worker's scan. None for
    /// values a scan cannot produce (all zeros: no scan). Tempo checks the grid itself.
    pub fn from_values(v: &[f32; SONG_LEN]) -> Option<Song> {
        let at = |name| v[SONG.iter().position(|n| *n == name).unwrap_or(0)];
        let level = |x: f32| x.is_finite() && x >= 0.0;
        let band = |floor, gain| level(at(floor)) && at(gain).is_finite() && at(gain) > 0.0;
        let valid = band("bassFloor", "bassGain")
            && band("midFloor", "midGain")
            && band("highFloor", "highGain")
            && (LIGHTNING_MIN..=LIGHTNING_TENSION).contains(&at("lightning"))
            && level(at("scanGain"))
            && at("scanGain") <= 1.0;
        let grid = (at("period") > 0.0).then(|| Grid {
            period: f64::from(at("period")),
            offset: f64::from(at("offset")),
            fit: unit(at("fit")),
            downbeat_confidence: unit(at("downbeatConfidence")),
        });
        valid.then(|| Song {
            floor: [at("bassFloor"), at("midFloor"), at("highFloor")],
            gain: [at("bassGain"), at("midGain"), at("highGain")],
            scan_gain: at("scanGain"),
            lightning: at("lightning"),
            grid,
        })
    }
}

/// The scan in progress: the last WAVEFORM_LEN samples, scratch for one frame and the
/// features of every frame so far.
pub struct Prescan {
    input: Vec<f32>,
    ring: Vec<f32>,
    received: u64,
    /// Next frame index; frame f ends at sample round(f / FPS * rate).
    next: u64,
    rate: f64,
    gain: f32,
    window: Vec<f64>,
    /// FFT twiddles: cos and sin of -TAU * k / WAVEFORM_LEN.
    twiddles: Vec<(f64, f64)>,
    re: Vec<f64>,
    im: Vec<f64>,
    wave: Vec<f32>,
    /// Linear power of each bin to TOP_HZ, (|X|/N)^2 capped at 1 (the analyser's 0 dB cap).
    power: Vec<f64>,
    frames: Vec<[f32; 4]>,
    /// Each frame's power as the RMS feature's square, uncapped (cues.rs intensity).
    loudness: Vec<f32>,
    /// Spectral flux of every frame, and the previous frame's compressed magnitudes.
    flux: Vec<f32>,
    last: Vec<f64>,
    song: Option<Song>,
    output: [f32; SONG_LEN],
    /// The cue timeline, built at `finish`.
    cues: Vec<f32>,
}

impl Prescan {
    /// A scan of about `seconds` of audio at `rate` Hz, played at `gain`. None for a rate
    /// outside 8-384 kHz.
    pub fn new(rate: f32, seconds: f32, gain: f32) -> Option<Self> {
        if !(rate.is_finite() && (RATE_MIN..=RATE_MAX).contains(&rate)) {
            return None;
        }
        let n = WAVEFORM_LEN;
        let frames = if seconds.is_finite() && (0.0..=3600.0).contains(&seconds) {
            (f64::from(seconds) * FPS) as usize + 1
        } else {
            0
        };
        Some(Prescan {
            input: vec![0.0; SLICE],
            ring: vec![0.0; n],
            received: 0,
            next: 1,
            rate: f64::from(rate),
            gain: if gain.is_finite() {
                gain.clamp(0.0, 1.0)
            } else {
                1.0
            },
            window: (0..n)
                .map(|i| {
                    let x = TAU * i as f64 / n as f64;
                    0.42 - 0.5 * x.cos() + 0.08 * (2.0 * x).cos()
                })
                .collect(),
            twiddles: (0..n / 2)
                .map(|k| {
                    let (sin, cos) = (-TAU * k as f64 / n as f64).sin_cos();
                    (cos, sin)
                })
                .collect(),
            re: vec![0.0; n],
            im: vec![0.0; n],
            wave: vec![0.0; n],
            power: vec![0.0; n / 2],
            frames: Vec::with_capacity(frames),
            loudness: Vec::with_capacity(frames),
            flux: Vec::with_capacity(frames),
            last: Vec::new(),
            song: None,
            output: [0.0; SONG_LEN],
            cues: Vec::new(),
        })
    }

    /// Where JS writes the next slice (SLICE samples); None once the scan has finished.
    pub fn input(&mut self) -> Option<&mut [f32]> {
        self.song.is_none().then_some(&mut self.input[..])
    }

    /// Analyse the first `count` samples of the input slice (at most SLICE). Non-finite
    /// samples are silence. Ignored after `finish`.
    pub fn push(&mut self, count: usize) {
        if self.song.is_some() {
            return;
        }
        for i in 0..count.min(SLICE) {
            let x = self.input[i];
            let x = if x.is_finite() { x * self.gain } else { 0.0 };
            self.ring[(self.received % WAVEFORM_LEN as u64) as usize] = x;
            self.received += 1;
            while self.frame_end(self.next) <= self.received {
                self.analyse();
                self.next += 1;
            }
        }
    }

    fn frame_end(&self, frame: u64) -> u64 {
        (frame as f64 / FPS * self.rate).round() as u64
    }

    /// One frame from the last WAVEFORM_LEN samples, like `analyse` in analyser.mjs.
    fn analyse(&mut self) {
        let n = WAVEFORM_LEN;
        for i in 0..n {
            let index = self.received as i64 - n as i64 + i as i64;
            self.wave[i] = if index >= 0 {
                self.ring[(index as u64 % n as u64) as usize]
            } else {
                0.0
            };
            self.re[i] = f64::from(self.wave[i]) * self.window[i];
            self.im[i] = 0.0;
        }
        fft(&mut self.re, &mut self.im, &self.twiddles);
        let mut flux = 0.0;
        let first = self.last.is_empty();
        // Only the bins the features read (to TOP_HZ); the flux uses the same ones. The bands
        // sum power directly: no dB round trip (playback gets dB from the analyser instead).
        let bins = ((TOP_HZ * n as f64 / self.rate).floor() as usize + 1).min(n / 2);
        self.last.resize(bins, 0.0);
        for k in 0..bins {
            let magnitude = self.re[k].hypot(self.im[k]) / n as f64;
            self.power[k] = (magnitude * magnitude).min(1.0);
            let compressed = (COMPRESS * magnitude).ln_1p();
            flux += (compressed - self.last[k]).max(0.0);
            self.last[k] = compressed;
        }
        self.flux.push(if first { 0.0 } else { flux as f32 });
        let power = &self.power;
        let frame = features_from_power(&self.wave, bins, self.rate as f32, n as f32, |k| power[k]);
        self.frames.push(frame);
        // The RMS feature is 2 x RMS capped at 1; the intensity needs it uncapped.
        let squares: f64 = self
            .wave
            .iter()
            .map(|&x| {
                if x.is_finite() {
                    f64::from(x.clamp(-1.0, 1.0)).powi(2)
                } else {
                    0.0
                }
            })
            .sum();
        self.loudness.push((4.0 * squares / n as f64) as f32);
    }

    /// Finish the scan with the playback's storm and release settings: levels, tension range
    /// and grid. Drops the frames. Calling it again returns the same values.
    pub fn finish(&mut self, storm: f32, release: f32) -> &[f32; SONG_LEN] {
        if self.song.is_none() {
            let frames = core::mem::take(&mut self.frames);
            let flux = core::mem::take(&mut self.flux);
            let loudness = core::mem::take(&mut self.loudness);
            let centre = (WAVEFORM_LEN / 2) as f64 / self.rate;
            let (song, strikes) = analyse_song(&frames, &flux, self.gain, storm, release, centre);
            let level = |band: usize, x: f32| unit((x - song.floor[band]) * song.gain[band]);
            let tuned = if self.gain > 0.0 {
                f64::from(TUNED_GAIN / self.gain)
            } else {
                1.0
            };
            let rhythm = local_rhythm(&flux, song.grid.map(|g| g.period));
            self.cues = cues::build(
                &frames,
                &loudness,
                &rhythm,
                level,
                &strikes,
                centre,
                1.0 / FPS,
                tuned,
            );
            let song = Song {
                lightning: lightning_rule(&self.cues, storm),
                ..song
            };
            self.output = song_output(&song, strikes.len(), frames.len());
            self.song = Some(song);
            // The scan's buffers are no longer needed: free them (the struct itself stays small).
            for buffer in [&mut self.re, &mut self.im, &mut self.window] {
                *buffer = Vec::new();
            }
            self.twiddles = Vec::new();
            self.input = Vec::new();
            self.ring = Vec::new();
            self.wave = Vec::new();
            self.power = Vec::new();
            self.last = Vec::new();
        }
        &self.output
    }

    /// The finished song, None before `finish`.
    pub fn song(&self) -> Option<Song> {
        self.song
    }

    /// The cue timeline (cues.rs layout); empty before `finish`.
    pub fn cues(&self) -> &[f32] {
        &self.cues
    }

    #[cfg(test)]
    fn frames_held(&self) -> usize {
        self.frames.capacity() + self.flux.capacity() + self.loudness.capacity()
    }
}

/// The flat output for JS (stored once, at finish).
fn song_output(song: &Song, onsets: usize, frames: usize) -> [f32; SONG_LEN] {
    let g = song.grid;
    [
        song.floor[0],
        song.gain[0],
        song.floor[1],
        song.gain[1],
        song.floor[2],
        song.gain[2],
        song.lightning,
        g.map_or(0.0, |g| g.period as f32),
        g.map_or(0.0, |g| g.offset as f32),
        g.map_or(0.0, |g| g.fit),
        g.map_or(0.0, |g| g.downbeat_confidence),
        onsets as f32,
        frames as f32,
        song.scan_gain,
    ]
}

/// Levels from the voiced frames, then a replay through `Signal` with them for the strikes,
/// then the grid from the flux. Returns the song and the frame index of every strike.
fn analyse_song(
    frames: &[[f32; 4]],
    flux: &[f32],
    gain: f32,
    storm: f32,
    release: f32,
    centre: f64,
) -> (Song, Vec<usize>) {
    let mut song = Song {
        scan_gain: gain,
        ..Song::DEFAULT
    };
    for band in 0..3 {
        let mut values: Vec<f32> = frames
            .iter()
            .filter(|f| f[0] > 0.0)
            .map(|f| f[band + 1])
            .collect();
        if values.len() < FPS as usize {
            continue;
        }
        values.sort_by(f32::total_cmp);
        let (quiet, loud) = (percentile(&values, QUIET), percentile(&values, LOUD));
        if loud - quiet >= MIN_RANGE {
            song.floor[band] = quiet;
            song.gain[band] = 1.0 / (loud - quiet);
        }
    }
    let strikes = replay(frames, &song, storm, release);
    // On the attacks' own times (window centres, as the cue timeline): the grid and the
    // accents share one clock.
    let times: Vec<f64> = strikes.iter().map(|&i| frame_time(i) - centre).collect();
    let bass: Vec<f32> = frames.iter().map(|f| f[1]).collect();
    song.grid = fit_grid(flux, &bass).map(|g| align(g, &times));
    (song, strikes)
}

/// Lightning needs the song's own top 5 % of storm tension: the playback storm follower run
/// over the timeline's intensity, over the frames with sound.
fn lightning_rule(timeline: &[f32], storm: f32) -> f32 {
    let frames = timeline.get(2).map_or(0, |&n| n as usize);
    let curve = &timeline[cues::HEADER..cues::HEADER + frames];
    let mut level = 0.0;
    let mut tensions: Vec<f32> = Vec::with_capacity(frames);
    for &x in curve {
        level = tension(level, intensity(x, storm), (1.0 / FPS) as f32);
        if x > 0.0 {
            tensions.push(level);
        }
    }
    if tensions.is_empty() {
        return LIGHTNING_TENSION;
    }
    tensions.sort_by(f32::total_cmp);
    percentile(&tensions, PEAK).clamp(LIGHTNING_MIN, LIGHTNING_TENSION)
}

/// Run the frames through a `Signal` with the song's levels (no grid, no timeline): the frame
/// index of every strike the live detector would fire on.
fn replay(frames: &[[f32; 4]], song: &Song, storm: f32, release: f32) -> Vec<usize> {
    let fired = OUTPUT.iter().position(|n| *n == "fired").unwrap_or(0);
    let mut signal = Signal::new();
    signal.use_song(
        Song {
            grid: None,
            ..*song
        },
        song.scan_gain,
    );
    let mut onsets = Vec::new();
    for (i, frame) in frames.iter().enumerate() {
        let out = signal.advance(
            *frame,
            (i + 1) as f64 / FPS,
            (1.0 / FPS) as f32,
            storm,
            release,
            false,
        );
        if out[fired] == 1.0 {
            onsets.push(i);
        }
    }
    onsets
}

/// The value at fraction `p` of sorted `values` (nearest rank).
fn percentile(sorted: &[f32], p: f32) -> f32 {
    let i = ((sorted.len() as f32 - 1.0) * p).round() as usize;
    sorted.get(i).copied().unwrap_or(0.0)
}

/// Move the grid onto the strike detector's timing: the median error of the strikes within
/// GRID_ALIGN of a beat (unchanged with fewer than ALIGN_MIN of them).
fn align(grid: Grid, strikes: &[f64]) -> Grid {
    let mut errors: Vec<f64> = strikes
        .iter()
        .map(|t| {
            let beats = (t - grid.offset) / grid.period;
            (beats - beats.round()) * grid.period
        })
        .filter(|e| e.abs() <= GRID_ALIGN)
        .collect();
    if errors.len() < ALIGN_MIN {
        return grid;
    }
    errors.sort_by(f64::total_cmp);
    let offset = grid.offset + errors[errors.len() / 2];
    Grid {
        offset: offset.rem_euclid(4.0 * grid.period),
        ..grid
    }
}

/// Media time of frame `i`: it ends at (i + 1) / FPS.
fn frame_time(i: usize) -> f64 {
    (i + 1) as f64 / FPS
}

/// One beat grid for the whole song from the spectral flux of its frames (every instrument's
/// attacks, not only the bass strikes) and the bass of each frame:
/// 1. the flux's autocorrelation, with its 2x and 3x lags and the tempo prior, picks the period;
/// 2. a search around it keeps the period whose beats line up the flux best (the phase
///    coherence of the flux), which also gives the offset, so the grid does not drift;
/// 3. the share of the flux within GRID_WINDOW of a beat, against chance, is the fit;
/// 4. the bass after each beat, summed per beat position modulo 4, chooses the downbeat,
///    which becomes beat 0.
///
/// None for under GRID_SECONDS of music or under FIT_MIN times the chance share on the beats.
/// ponytail: one tempo per song; a song with tempo changes gets the grid of its main tempo
/// and live tracking takes over where it does not fit (Tempo). Upgrade to piecewise grids if
/// real songs need it.
pub fn fit_grid(flux: &[f32], bass: &[f32]) -> Option<Grid> {
    let n = flux.len();
    if (n as f64) < GRID_SECONDS * FPS {
        return None;
    }
    let onset = detrend(flux);
    let total: f64 = onset.iter().sum();
    if total <= 0.0 {
        return None;
    }
    let (lo, hi) = (
        (f64::from(PERIOD_MIN) * FPS).ceil() as usize,
        (f64::from(PERIOD_MAX) * FPS).floor() as usize,
    );
    // Every autocorrelation lag the scores read (lo - 1 up to 3 hi + 1), each summed once.
    let ac: Vec<f64> = (0..=(3 * hi + 1).min(n))
        .map(|lag| {
            if lag + 1 < lo {
                0.0 // never read
            } else {
                (lag..n).map(|i| onset[i] * onset[i - lag]).sum()
            }
        })
        .collect();
    let at = |lag: usize| ac.get(lag).copied().unwrap_or(0.0); // past the song: no overlap
    // A period between two whole frames splits its peak: count ±1 frame as the same lag.
    let near = |lag: usize| at(lag - 1) + at(lag) + at(lag + 1);
    let prior = |lag: usize| {
        let octaves = (60.0 * FPS / lag as f64 / PRIOR_BPM).log2() / PRIOR_OCTAVES;
        (-0.5 * octaves * octaves).exp()
    };
    // Each candidate's score once; the same order and comparison pick the same lag.
    let scores: Vec<f64> = (lo..=hi)
        .map(|lag| (near(lag) + near(2 * lag) / 2.0 + near(3 * lag) / 3.0) * prior(lag))
        .collect();
    let lag = (lo..=hi).max_by(|a, b| scores[a - lo].total_cmp(&scores[b - lo]))?;
    let coherence = |period: f64| coherence(&onset, period);
    // The best period of the search and its coherence (kept for the offset).
    let search = |centre: f64, width: f64| {
        (0..=SEARCH_STEPS)
            .map(|i| centre * (1.0 - width + 2.0 * width * i as f64 / SEARCH_STEPS as f64))
            .map(|p| (p, coherence(p)))
            .max_by(|a, b| a.1.0.total_cmp(&b.1.0))
    };
    // A tempo near `seconds`: its refined period, offset, the share of the flux on its beats
    // and that share over chance.
    let tempo = |seconds: f64| {
        let (coarse, _) = search(seconds, SEARCH)?;
        let (period, (_, phase)) = search(coarse, 2.0 * SEARCH / SEARCH_STEPS as f64)?;
        if !(f64::from(PERIOD_MIN)..=f64::from(PERIOD_MAX)).contains(&period) {
            return None;
        }
        let offset = (phase / TAU * period).rem_euclid(period);
        let (mut on, mut frames) = (0.0, 0);
        for (i, w) in onset.iter().enumerate() {
            let beats = (frame_time(i) - offset) / period;
            if ((beats - beats.round()) * period).abs() <= GRID_WINDOW {
                on += w;
                frames += 1;
            }
        }
        let (share, chance) = (on / total, frames as f64 / n as f64);
        Some((period, offset, share, share / chance.max(1e-9)))
    };
    let found = tempo(lag as f64 / FPS)?;
    let (period, mut offset, _, ratio) = match tempo(found.0 / 2.0) {
        Some(double) if double.2 - found.2 >= DOUBLE * found.2 => double,
        _ => found,
    };
    if ratio < FIT_MIN {
        return None;
    }
    let fit = ((ratio - 1.0) / (FIT_FULL - 1.0)).clamp(0.0, 1.0) as f32;
    // Accent of each beat: the peak bass over the ACCENT_FRAMES from its frame.
    let mut accents = [0.0f32; 4];
    let beats = ((frame_time(n - 1) - offset) / period).floor().max(0.0) as usize;
    for k in 0..=beats {
        let first = ((offset + k as f64 * period) * FPS).round().max(1.0) as usize - 1;
        let peak = bass
            .get(first..(first + ACCENT_FRAMES).min(bass.len()))
            .unwrap_or(&[])
            .iter()
            .copied()
            .filter(|b| b.is_finite())
            .fold(0.0, f32::max);
        accents[k % 4] += peak;
    }
    let mut order = [0usize, 1, 2, 3];
    order.sort_by(|a, b| accents[*b].total_cmp(&accents[*a]));
    let (best, second) = (accents[order[0]], accents[order[1]]);
    let margin = if best > 0.0 {
        (best - second) / best
    } else {
        0.0
    };
    let downbeat_confidence = if margin >= ACCENT_MARGIN { margin } else { 0.0 };
    if downbeat_confidence > 0.0 {
        offset += order[0] as f64 * period;
    }
    Some(Grid {
        period,
        // Any multiple of four beats away is the same grid: keep the offset near zero.
        offset: offset.rem_euclid(4.0 * period),
        fit,
        downbeat_confidence,
    })
}

/// The flux minus its centred 1 s moving mean (a running sum), clipped at 0: its attacks.
fn detrend(flux: &[f32]) -> Vec<f64> {
    let n = flux.len();
    let mut sum = vec![0.0f64; n + 1];
    for (i, f) in flux.iter().enumerate() {
        sum[i + 1] = sum[i] + f64::from(if f.is_finite() { *f } else { 0.0 });
    }
    (0..n)
        .map(|i| {
            let (a, b) = (i.saturating_sub(DETREND / 2), (i + DETREND / 2).min(n));
            let mean = (sum[b] - sum[a]) / (b - a) as f64;
            (sum[i + 1] - sum[i] - mean).max(0.0)
        })
        .collect()
}

/// Phase coherence of the detrended flux at a period (seconds): its strength and the beat
/// phase. Frames with no flux add exactly nothing: their trigonometry is skipped.
fn coherence(onset: &[f64], period: f64) -> (f64, f64) {
    let (c, s) =
        onset
            .iter()
            .enumerate()
            .filter(|(_, w)| **w != 0.0)
            .fold((0.0, 0.0), |(c, s), (i, w)| {
                let (sin, cos) = (TAU * frame_time(i) / period).sin_cos();
                (c + w * cos, s + w * sin)
            });
    (c.hypot(s), s.atan2(c))
}

/// Local rhythm, seconds before (at least RHYTHM_PERIODS beats) and after each frame it looks
/// at: mostly back. Ahead, one beat (and GRID_WINDOW), so a rhythm that begins after a
/// beatless part takes over on its first beat; at the very start of a song whose first struck
/// beat comes within RHYTHM_START (nothing to look back on yet), RHYTHM_START, so a song that
/// starts on its beat locks at once.
const RHYTHM_BEFORE: f64 = 3.0;
const RHYTHM_PERIODS: f64 = 4.0;
const RHYTHM_START: f64 = 1.0;
/// A window with under this share of the song's average flux has no rhythm to judge.
const RHYTHM_FLUX: f64 = 0.1;
/// Rhythm is repeated: at least this many distinct beats in the window must be struck (their
/// flux at least STRUCK of the song's 90th-percentile beat), so one hit that happens to fall
/// on the grid is not a rhythm.
const RHYTHM_BEATS: usize = 2;
const STRUCK: f64 = 0.2;

/// How well each part of the song keeps the grid's beat (`period`, seconds; None: no grid),
/// per frame, 0..1: the share of the detrended flux within GRID_WINDOW of a beat around the
/// frame, over chance, on the scale of the grid's fit (twice chance 0.5, FIT_FULL times 1);
/// 0 unless RHYTHM_BEATS distinct beats there are struck. The beats are phased on the flux
/// itself (same clock as the flux). Beatless parts, breaks and isolated or irregular hits
/// stay at 0; rhythm without bass counts.
fn local_rhythm(flux: &[f32], period: Option<f64>) -> Vec<f32> {
    let n = flux.len();
    let Some(period) = period.filter(|p| *p > 0.0) else {
        return vec![0.0; n];
    };
    let onset = detrend(flux);
    let offset = (coherence(&onset, period).1 / TAU * period).rem_euclid(period);
    let beat_of = |i: usize| (frame_time(i) - offset) / period;
    let beats_total = beat_of(n.saturating_sub(1)).round().max(0.0) as usize + 1;
    let mut on_beat = vec![0.0f64; beats_total]; // each beat's flux
    let mut all = vec![0.0f64; n + 1];
    let mut on = vec![0.0f64; n + 1];
    let mut hits = vec![0usize; n + 1];
    for (i, w) in onset.iter().enumerate() {
        let k = beat_of(i);
        let hit = ((k - k.round()) * period).abs() <= GRID_WINDOW;
        all[i + 1] = all[i] + w;
        on[i + 1] = on[i] + if hit { *w } else { 0.0 };
        hits[i + 1] = hits[i] + usize::from(hit);
        if let Some(b) = on_beat
            .get_mut(k.round() as usize)
            .filter(|_| hit && k >= -0.5)
        {
            *b += w;
        }
    }
    // Struck beats, counted at the frame of their centre.
    let mut sorted = on_beat.clone();
    sorted.sort_by(f64::total_cmp);
    let typical = sorted[((sorted.len() - 1) as f64 * 0.9).round() as usize];
    let mut struck = vec![0usize; n + 1];
    for i in 0..n {
        let k = beat_of(i);
        let centre = (k - k.round()).abs() * period < 0.5 / FPS && k.round() >= 0.0;
        let strong = centre
            && on_beat
                .get(k.round() as usize)
                .is_some_and(|&b| typical > 0.0 && b >= STRUCK * typical);
        struck[i + 1] = struck[i] + usize::from(strong);
    }
    let average = all[n] / n.max(1) as f64;
    let back = (RHYTHM_BEFORE.max(RHYTHM_PERIODS * period) * FPS) as usize;
    let (ahead, start) = (
        ((period + GRID_WINDOW) * FPS) as usize,
        (RHYTHM_START * FPS) as usize,
    );
    // Only a song whose rhythm is there from the start gets the longer first look ahead.
    let starts_on_beat = (1..=n.min(start + 1)).any(|i| struck[i] > 0);
    (0..n)
        .map(|i| {
            let reach = if i < back && starts_on_beat {
                ahead.max(start)
            } else {
                ahead
            };
            let (a, b) = (i.saturating_sub(back), (i + reach + 1).min(n));
            let (total, frames) = (all[b] - all[a], b - a);
            if total <= RHYTHM_FLUX * average * frames as f64
                || hits[b] == hits[a]
                || struck[b] - struck[a] < RHYTHM_BEATS
            {
                return 0.0;
            }
            let share = (on[b] - on[a]) / total;
            let chance = (hits[b] - hits[a]) as f64 / frames as f64;
            ((share / chance - 1.0) / (FIT_FULL - 1.0)).clamp(0.0, 1.0) as f32
        })
        .collect()
}

/// In-place iterative radix-2 FFT (length a power of two), the same as analyser.mjs.
/// `twiddles[k]` is (cos, sin) of -TAU * k / len, for k < len / 2.
pub fn fft(re: &mut [f64], im: &mut [f64], twiddles: &[(f64, f64)]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut size = 2;
    while size <= n {
        let stride = n / size;
        for start in (0..n).step_by(size) {
            for k in 0..size / 2 {
                let (cos, sin) = twiddles[k * stride];
                let (a, b) = (start + k, start + k + size / 2);
                let tr = re[b] * cos - im[b] * sin;
                let ti = re[b] * sin + im[b] * cos;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        size <<= 1;
    }
}

/// Start a scan of about `seconds` at `rate` Hz, played at `gain`. Null for an unusable rate.
#[unsafe(no_mangle)]
pub extern "C" fn prescan_new(rate: f32, seconds: f32, gain: f32) -> *mut Prescan {
    Prescan::new(rate, seconds, gain).map_or(core::ptr::null_mut(), |p| Box::into_raw(Box::new(p)))
}

/// Release a scan. Null is ignored.
///
/// # Safety
/// `scan` is null or came from `prescan_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn prescan_free(scan: *mut Prescan) {
    if !scan.is_null() {
        drop(unsafe { Box::from_raw(scan) });
    }
}

/// Where JS writes the next slice of SLICE mono samples. Null for a null or finished scan.
///
/// # Safety
/// `scan` is null or a live pointer from `prescan_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn prescan_input(scan: *mut Prescan) -> *mut f32 {
    unsafe { scan.as_mut() }
        .and_then(|s| s.input())
        .map_or(core::ptr::null_mut(), |input| input.as_mut_ptr())
}

/// Analyse the first `count` samples of the input slice.
///
/// # Safety
/// `scan` is null or a live pointer from `prescan_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn prescan_push(scan: *mut Prescan, count: u32) {
    if let Some(s) = unsafe { scan.as_mut() } {
        s.push(count as usize);
    }
}

/// The finished scan's cue timeline (`prescan_cues_len` floats; cues.rs layout). Null for a
/// null or unfinished scan.
///
/// # Safety
/// `scan` is null or a live pointer from `prescan_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn prescan_cues(scan: *const Prescan) -> *const f32 {
    unsafe { scan.as_ref() }
        .filter(|s| !s.cues.is_empty())
        .map_or(core::ptr::null(), |s| s.cues.as_ptr())
}

/// Length of `prescan_cues` (0 for a null or unfinished scan).
///
/// # Safety
/// `scan` is null or a live pointer from `prescan_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn prescan_cues_len(scan: *const Prescan) -> u32 {
    unsafe { scan.as_ref() }.map_or(0, |s| s.cues.len() as u32)
}

/// Finish the scan; returns the SONG array (null for a null scan).
///
/// # Safety
/// `scan` is null or a live pointer from `prescan_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn prescan_finish(
    scan: *mut Prescan,
    storm: f32,
    release: f32,
) -> *const f32 {
    unsafe { scan.as_mut() }.map_or(core::ptr::null(), |s| s.finish(storm, release).as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tempo::tests::beat_in;

    const RATE: f32 = 48000.0;
    const BPMS: [f64; 5] = [70.0, 96.0, 120.0, 140.0, 174.0];

    /// Kicks (80 Hz, 60 ms, decaying) on `beats(k) -> Option<(time, strength)>`, over a quiet
    /// 440 Hz pad so every frame is voiced; `swell` scales the kicks from 0.3 to 1 over the song.
    fn kicks(seconds: f64, times: &[(f64, f32)], swell: bool) -> Vec<f32> {
        let rate = f64::from(RATE);
        let mut out: Vec<f32> = (0..(seconds * rate) as usize)
            .map(|i| (0.02 * (TAU * 440.0 * i as f64 / rate).sin()) as f32)
            .collect();
        for &(t, strength) in times {
            let gain = if swell { 0.3 + 0.7 * t / seconds } else { 1.0 };
            let start = (t * rate) as usize;
            for i in 0..(0.06 * rate) as usize {
                if let Some(x) = out.get_mut(start + i) {
                    let s = i as f64 / rate;
                    *x += (0.8
                        * gain
                        * f64::from(strength)
                        * (-s / 0.02).exp()
                        * (TAU * 80.0 * s).sin()) as f32;
                }
            }
        }
        out
    }

    fn beat_times(bpm: f64, start: f64, seconds: f64) -> Vec<(f64, f32)> {
        let period = 60.0 / bpm;
        (0..)
            .map(|k| start + k as f64 * period)
            .take_while(|t| *t < seconds)
            .map(|t| (t, beat_in(period, start, true, t, 1e-6).unwrap_or(0.0)))
            .collect()
    }

    fn scan(samples: &[f32], slice: usize) -> Prescan {
        let mut p = Prescan::new(RATE, samples.len() as f32 / RATE, 1.0).unwrap();
        for chunk in samples.chunks(slice) {
            p.input().unwrap()[..chunk.len()].copy_from_slice(chunk);
            p.push(chunk.len());
        }
        p
    }

    #[test]
    fn fft_gives_the_analyser_spectrum_of_a_sine() {
        let n = WAVEFORM_LEN;
        let mut p = Prescan::new(RATE, 1.0, 1.0).unwrap();
        let samples: Vec<f32> = (0..n)
            .map(|i| (TAU * 64.0 * i as f64 / n as f64).sin() as f32)
            .collect();
        p.input().unwrap()[..n].copy_from_slice(&samples);
        p.received = 0;
        for &x in &samples {
            p.ring[(p.received % n as u64) as usize] = x;
            p.received += 1;
        }
        p.analyse();
        // Blackman's coherent gain is 0.42; a unit sine's bin holds half of it: -13.56 dB.
        let db = |k: usize| 10.0 * p.power[k].log10();
        let expected = 20.0 * (0.21f64).log10();
        assert!((db(64) - expected).abs() < 0.05, "{}", db(64));
        assert!(db(300) < -100.0, "{}", db(300));
        let [rms, bass, mid, high] = p.frames[0];
        assert!(
            rms > 0.9 && bass < 1e-6 && mid > 0.4 && high < 1e-6,
            "{:?}",
            p.frames[0]
        );
    }

    #[test]
    fn frames_match_the_offline_analyser_count_whatever_the_slices() {
        let samples = kicks(3.0, &beat_times(120.0, 0.2, 3.0), false);
        let (mut a, mut b) = (scan(&samples, SLICE), scan(&samples, 997));
        assert_eq!(a.frames.len(), (3.0 * FPS) as usize);
        assert_eq!(a.frames, b.frames);
        assert_eq!(a.finish(1.0, 0.22), b.finish(1.0, 0.22));
    }

    #[test]
    fn percentiles_pick_by_nearest_rank() {
        let v: Vec<f32> = (0..=100).map(|i| i as f32).collect();
        assert_eq!(percentile(&v, 0.1), 10.0);
        assert_eq!(percentile(&v, 0.98), 98.0);
        assert_eq!(percentile(&[], 0.5), 0.0);
    }

    #[test]
    fn a_whole_song_gives_its_beat_grid_with_the_downbeat_as_beat_zero() {
        for bpm in BPMS {
            let (period, start) = (60.0 / bpm, 0.37);
            let mut p = scan(&kicks(40.0, &beat_times(bpm, start, 40.0), false), SLICE);
            p.finish(1.0, 0.22);
            let g = p
                .song()
                .unwrap()
                .grid
                .unwrap_or_else(|| panic!("{bpm}: no grid"));
            assert!(
                (g.period / period - 1.0).abs() < 0.002,
                "{bpm}: {}",
                g.period
            );
            // Beat 0 must be a true downbeat (start + 4k periods), within 20 ms; the scan's
            // frames end up to one frame after the kick, so allow that lag.
            let lag = ((g.offset - start) / (4.0 * period) + 0.5).rem_euclid(1.0) - 0.5;
            assert!(
                (lag * 4.0 * period).abs() < 0.02 + 1.0 / FPS,
                "{bpm}: offset {} ",
                g.offset
            );
            assert!(g.fit > 0.8 && g.downbeat_confidence > 0.0, "{bpm}: {g:?}");
        }
    }

    #[test]
    fn levels_come_from_the_song_and_silence_keeps_the_defaults() {
        let mut p = scan(&kicks(20.0, &beat_times(120.0, 0.1, 20.0), true), SLICE);
        let song = {
            p.finish(1.0, 0.22);
            p.song().unwrap()
        };
        assert!(song.floor[0] >= 0.0 && song.gain[0] > 1.0, "{song:?}");
        assert_ne!(song.gain[0], SCENE_GAIN[0]);
        let mut quiet = scan(&vec![0.0; 5 * RATE as usize], SLICE);
        quiet.finish(1.0, 0.22);
        assert_eq!(
            Song {
                scan_gain: 0.0,
                ..quiet.song().unwrap()
            },
            Song::DEFAULT
        );
    }

    /// Attack times in the timeline against kicks at known times, off the frame grid.
    fn attack_errors(rate_seed: f64) -> (Vec<f64>, usize) {
        let truth: Vec<(f64, f32)> = (0..40)
            .map(|k| {
                (
                    1.0 + k as f64 * 0.5 + (k as f64 * rate_seed) % (1.0 / FPS),
                    1.0,
                )
            })
            .collect();
        let mut p = scan(&kicks(22.0, &truth, false), SLICE);
        p.finish(1.0, 0.22);
        let c = p.cues();
        let (n, m) = (c[2] as usize, c[3] as usize);
        let times = &c[cues::HEADER + cues::CURVES * n..cues::HEADER + cues::CURVES * n + m];
        let errors = truth
            .iter()
            .filter_map(|(t, _)| {
                times
                    .iter()
                    .map(|&e| f64::from(e) - t)
                    .min_by(|a, b| a.abs().total_cmp(&b.abs()))
            })
            .collect();
        (errors, m)
    }

    #[test]
    fn timeline_attacks_land_on_the_kicks() {
        for seed in [0.0037, 0.0071, 0.0113] {
            let (mut errors, count) = attack_errors(seed);
            assert_eq!(count, 40, "every kick once");
            errors.sort_by(f64::total_cmp);
            let median = errors[errors.len() / 2];
            let (lo, hi) = (errors[0], errors[errors.len() - 1]);
            println!("attack error median {median:.4} s, range {lo:.4}..{hi:.4}");
            assert!(median.abs() <= 0.006, "{median}");
            assert!(hi - lo <= 1.0 / FPS + 1e-3, "{lo}..{hi}");
        }
    }

    #[test]
    fn the_timeline_follows_loud_and_quiet_parts_whatever_the_scan_gain() {
        // 10 s quiet pad, 10 s loud kicks, 10 s quiet pad.
        let rate = f64::from(RATE);
        let mut samples: Vec<f32> = (0..(30.0 * rate) as usize)
            .map(|i| (0.01 * (TAU * 440.0 * i as f64 / rate).sin()) as f32)
            .collect();
        let loud = kicks(10.0, &beat_times(120.0, 0.0, 10.0), false);
        for (i, x) in loud.iter().enumerate() {
            samples[(10.0 * rate) as usize + i] += x; // unclipped at both gains
        }
        let curve = |gain: f32| {
            let mut p = Prescan::new(RATE, 30.0, gain).unwrap();
            for chunk in samples.chunks(SLICE) {
                p.input().unwrap()[..chunk.len()].copy_from_slice(chunk);
                p.push(chunk.len());
            }
            p.finish(1.0, 0.22);
            let mut c = cues::Cues::default();
            c.input(p.cues().len()).unwrap().copy_from_slice(p.cues());
            assert!(c.commit());
            [5.0, 15.0, 25.0].map(|t| c.intensity(t))
        };
        let [a, b, c] = curve(0.7);
        // The song's loud part reaches its top (the relative 70 %) plus its absolute level.
        assert!(a < 0.1 && b > 0.65 && c < 0.1, "{a} {b} {c}");
        // A scan at another gain gives the same timeline (to rounding).
        let other = curve(0.35);
        assert!(
            other
                .iter()
                .zip([a, b, c])
                .all(|(x, y)| (x - y).abs() < 1e-3),
            "{other:?}"
        );
    }

    #[test]
    fn loud_sections_keep_their_contrast_above_the_rms_features_cap() {
        // Square waves at 0.75 / 1 / 0.75: at the 0.7 scan gain the RMS feature (2 x RMS,
        // capped at 1) saturates in all three, but the loud middle must still stand out.
        let rate = f64::from(RATE);
        let samples: Vec<f32> = (0..(30.0 * rate) as usize)
            .map(|i| {
                let t = i as f64 / rate;
                let amp = if (10.0..20.0).contains(&t) { 1.0 } else { 0.75 };
                if (t * 220.0).fract() < 0.5 { amp } else { -amp }
            })
            .collect();
        let mut p = Prescan::new(RATE, 30.0, 0.7).unwrap();
        for chunk in samples.chunks(SLICE) {
            p.input().unwrap()[..chunk.len()].copy_from_slice(chunk);
            p.push(chunk.len());
        }
        p.finish(1.0, 0.22);
        let mut c = cues::Cues::default();
        c.input(p.cues().len()).unwrap().copy_from_slice(p.cues());
        assert!(c.commit());
        let [a, b, d] = [5.0, 15.0, 25.0].map(|t| c.intensity(t));
        // 2.5 dB on the 12 dB minimum span: +0.15 (was 0.3 / 0.3 / 0.3 on the capped feature).
        assert!(b > a + 0.1 && b > d + 0.1, "{a} {b} {d}");
    }

    /// Reach from two independent scans of the same audio, the second at twice the amplitude
    /// (+6 dB): within 0.02 everywhere (Task 12f Step 1, R5-1).
    #[test]
    fn reach_ignores_the_recording_level() {
        let rate = f64::from(RATE);
        let reach = |samples: &[f32]| {
            let mut p = Prescan::new(RATE, samples.len() as f32 / RATE, 0.7).unwrap();
            for chunk in samples.chunks(SLICE) {
                p.input().unwrap()[..chunk.len()].copy_from_slice(chunk);
                p.push(chunk.len());
            }
            p.finish(1.0, 0.22);
            let mut c = cues::Cues::default();
            c.input(p.cues().len()).unwrap().copy_from_slice(p.cues());
            assert!(c.commit());
            (0..(samples.len() as f64 / rate * 2.0) as usize)
                .map(|k| c.reach(k as f64 * 0.5))
                .collect::<Vec<f32>>()
        };
        let plateaus = |levels: [f64; 3], square: bool, gain: f64| -> Vec<f32> {
            (0..(90.0 * rate) as usize)
                .map(|i| {
                    let t = i as f64 / rate;
                    let rms = levels[((t / 30.0) as usize).min(2)] * gain;
                    let x = if square {
                        if (t * 220.0).fract() < 0.5 { rms } else { -rms }
                    } else {
                        rms * std::f64::consts::SQRT_2 * (TAU * 220.0 * t).sin()
                    };
                    x as f32
                })
                .collect()
        };
        for (levels, square) in [([0.03, 0.06, 0.12], false), ([0.15, 0.30, 0.45], true)] {
            let (a, b) = (
                reach(&plateaus(levels, square, 1.0)),
                reach(&plateaus(levels, square, 2.0)),
            );
            assert!(
                a.iter().any(|&r| r > 0.9) && a.iter().any(|&r| r < 0.1),
                "{a:?}"
            );
            for (k, (x, y)) in a.iter().zip(&b).enumerate() {
                assert!(
                    (x - y).abs() < 0.02,
                    "{levels:?} at {} s: {x} vs {y}",
                    k as f64 * 0.5
                );
            }
        }
    }

    #[test]
    fn a_flat_recording_never_becomes_a_storm() {
        let rate = f64::from(RATE);
        // A steady pad with slow small swells, and steady noise: no loud part to find.
        let pad: Vec<f32> = (0..(40.0 * rate) as usize)
            .map(|i| {
                let t = i as f64 / rate;
                (0.02 * (1.0 + 0.2 * (t * 0.5).sin()) * (TAU * 220.0 * t).sin()) as f32
            })
            .collect();
        let mut x = 7u32;
        let noise: Vec<f32> = (0..(40.0 * rate) as usize)
            .map(|_| {
                x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                ((x >> 8) as f32 / 16_777_216.0 - 0.5) * 0.04
            })
            .collect();
        for samples in [pad, noise] {
            let mut p = scan(&samples, SLICE);
            p.finish(1.0, 0.22);
            let c = p.cues();
            let n = c[2] as usize;
            let top = c[cues::HEADER..cues::HEADER + n]
                .iter()
                .fold(0.0f32, |m, &v| m.max(v));
            assert!(top < 0.35, "{top}");
        }
        // Silence: a timeline of zeros.
        let mut p = scan(&vec![0.0; 5 * RATE as usize], SLICE);
        p.finish(1.0, 0.22);
        let n = p.cues()[2] as usize;
        assert!(
            p.cues()[cues::HEADER..cues::HEADER + cues::CURVES * n]
                .iter()
                .all(|&v| v == 0.0)
        );
    }

    /// Scan `samples`, play the scan's frames back with its song and timeline (as the app
    /// does) and read the tempo confidence at `times`.
    fn confidence_at(samples: &[f32], times: &[f64]) -> Vec<f32> {
        let mut p = scan(samples, SLICE);
        p.finish(1.0, 0.22);
        let frames = scan(samples, SLICE).frames;
        let mut s = Signal::new();
        s.use_song(p.song().unwrap(), 1.0);
        s.cues_input(p.cues().len())
            .unwrap()
            .copy_from_slice(p.cues());
        assert!(s.use_cues());
        let at = OUTPUT.iter().position(|n| *n == "tempoConfidence").unwrap();
        let mut out = vec![0.0; times.len()];
        for (i, f) in frames.iter().enumerate() {
            let t = (i + 1) as f64 / FPS;
            let v = s.advance(*f, t, 1.0 / 60.0, 1.0, 0.22, false)[at];
            for (o, w) in out.iter_mut().zip(times) {
                if (t - w).abs() < 0.5 / FPS {
                    *o = v;
                }
            }
        }
        out
    }

    #[test]
    fn the_grid_drives_only_where_the_song_keeps_its_beat() {
        // Irregular kicks in a 10 s introduction, then 120 BPM.
        // One hit exactly on the later grid in a beatless introduction, then 120 BPM.
        let mut hits = vec![(2.0, 1.0)];
        hits.extend(beat_times(120.0, 10.0, 30.0));
        let c = confidence_at(&kicks(30.0, &hits, false), &[1.5, 3.0, 5.0, 15.0]);
        assert!(
            c[..3].iter().all(|&v| v < 0.5) && c[3] > 0.5,
            "aligned hit {c:?}"
        );
        // The same in a break: one on-grid hit in 7 s of pad.
        let mut beats = beat_times(120.0, 0.0, 10.0);
        beats.push((13.0, 1.0));
        beats.extend(beat_times(120.0, 17.0, 30.0));
        let c = confidence_at(&kicks(30.0, &beats, false), &[14.0, 15.5, 22.0]);
        assert!(
            c[0] < 0.9 && c[1] < 0.5 && c[2] > 0.5,
            "aligned hit in a break {c:?}"
        );
        let mut hits = vec![(2.17, 1.0), (3.41, 1.0), (4.12, 1.0)];
        hits.extend(beat_times(120.0, 10.0, 30.0));
        let c = confidence_at(
            &kicks(30.0, &hits, false),
            &[3.5, 5.0, 6.0, 9.0, 15.0, 25.0],
        );
        // The grid (fit 1) does not drive the introduction; what is left is the live
        // tracker's own guess from the three hits, under its takeover level.
        assert!(
            c[..4].iter().all(|&v| v < 0.5) && c[4] > 0.5 && c[5] > 0.5,
            "intro {c:?}"
        );
        // A rhythmic break: 120 BPM, 7 s of pad alone, 120 BPM again. The grid (fit 1) stops
        // driving; the live clock carries the beat a few seconds and fades (13 s, 15 s).
        let mut beats = beat_times(120.0, 0.0, 10.0);
        beats.extend(beat_times(120.0, 17.0, 30.0));
        let c = confidence_at(&kicks(30.0, &beats, false), &[8.0, 13.0, 15.0, 22.0]);
        assert!(
            c[0] > 0.5 && c[1] < 0.9 && c[2] < 0.5 && c[3] > 0.5,
            "break {c:?}"
        );
        // The grid takes over on the rhythm's first beat, not beats before it, at any tempo.
        for bpm in [90.0, 120.0, 200.0] {
            let c = confidence_at(
                &kicks(30.0, &beat_times(bpm, 10.0, 30.0), false),
                &[9.9, 12.0],
            );
            assert!(c[0] < 0.4 && c[1] > 0.5, "{bpm} BPM after a pad {c:?}");
        }
        // The same after a short pad, still inside the song's first look-back window.
        let c = confidence_at(
            &kicks(12.0, &beat_times(200.0, 2.0, 12.0), false),
            &[1.9, 5.0],
        );
        assert!(c[0] < 0.4 && c[1] > 0.5, "200 BPM after a 2 s pad {c:?}");
        // Rhythm without bass: 5 kHz ticks every 0.5 s.
        let rate = f64::from(RATE);
        let ticks: Vec<f32> = (0..(30.0 * rate) as usize)
            .map(|i| {
                let into = (i as f64 / rate) % 0.5;
                (0.5 * (-into / 0.01).exp() * (TAU * 5000.0 * into).sin()) as f32
            })
            .collect();
        let c = confidence_at(&ticks, &[10.0, 20.0]);
        assert!(c.iter().all(|&v| v > 0.5), "ticks {c:?}");
    }

    #[test]
    fn lightning_fires_at_the_songs_own_peaks() {
        let samples = kicks(40.0, &beat_times(120.0, 0.1, 40.0), true);
        let mut p = scan(&samples, SLICE);
        p.finish(1.0, 0.22);
        let song = p.song().unwrap();
        assert!(song.lightning < LIGHTNING_TENSION, "{}", song.lightning);
        // Played back with the song and its timeline (as the app does): some bolts, at least
        // LIGHTNING_GAP apart.
        let frames = scan(&samples, SLICE).frames;
        let bolts = |song: Option<Song>| {
            let mut s = Signal::new();
            if let Some(song) = song {
                s.use_song(song, 1.0);
                s.cues_input(p.cues().len())
                    .unwrap()
                    .copy_from_slice(p.cues());
                assert!(s.use_cues());
            }
            let at = OUTPUT.iter().position(|n| *n == "lightning").unwrap();
            let mut last = 0.0;
            let mut count = 0;
            for (i, f) in frames.iter().enumerate() {
                let v = s.advance(*f, (i + 1) as f64 / FPS, 1.0 / 60.0, 1.0, 0.22, false)[at];
                count += usize::from(v > last && last < 0.05 && v > 0.0);
                last = v;
            }
            count
        };
        let n = bolts(Some(song));
        assert!(n > 0 && n <= 40, "{n}");
    }

    #[test]
    fn grid_needs_enough_music_with_a_pulse() {
        assert_eq!(fit_grid(&[1.0; 100], &[0.0; 100]), None);
        // Noise-like flux (a fixed pseudo-random sequence) has no pulse.
        let mut x = 1u32;
        let noise: Vec<f32> = (0..3600)
            .map(|_| {
                x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (x >> 8) as f32 / 16_777_216.0
            })
            .collect();
        assert_eq!(fit_grid(&noise, &vec![0.0; 3600]), None);
        assert_eq!(fit_grid(&[0.0; 3600], &[0.0; 3600]), None);
        assert_eq!(fit_grid(&[f32::NAN; 3600], &[f32::NAN; 3600]), None);
    }

    #[test]
    fn the_scan_frees_its_frames_and_ignores_input_after_finish() {
        let mut p = scan(&kicks(2.0, &[], false), SLICE);
        assert!(p.frames_held() > 0);
        let first = *p.finish(1.0, 0.22);
        assert_eq!(p.frames_held(), 0);
        assert!(p.input().is_none());
        p.push(SLICE);
        assert_eq!(*p.finish(1.0, 0.22), first);
    }

    #[test]
    fn a_song_survives_the_trip_through_its_values() {
        let mut p = scan(&kicks(20.0, &beat_times(120.0, 0.1, 20.0), true), SLICE);
        let values = *p.finish(1.0, 0.22);
        let song = p.song().unwrap();
        let back = Song::from_values(&values).unwrap();
        let g = (song.grid.unwrap(), back.grid.unwrap());
        assert!((g.0.period - g.1.period).abs() < 1e-6 && (g.0.offset - g.1.offset).abs() < 1e-6);
        assert_eq!(Song { grid: None, ..back }, Song { grid: None, ..song });
        assert_eq!(Song::from_values(&[0.0; SONG_LEN]), None);
        // Floor, gain, lightning, scan gain: values a scan never produces.
        let bad = [
            (0, f32::NAN),
            (0, -1.0),
            (1, 0.0),
            (1, f32::INFINITY),
            (6, f32::NAN),
            (6, 0.9),
            (6, 0.0),
            (13, -0.5),
            (13, 2.0),
        ];
        for (i, x) in bad {
            let mut v = values;
            v[i] = x;
            assert_eq!(Song::from_values(&v), None, "{} = {x}", SONG[i]);
        }
    }

    #[test]
    fn hostile_input_stays_finite() {
        for rate in [f32::NAN, f32::INFINITY, 0.0, -48000.0, 100.0, 1e9] {
            assert!(Prescan::new(rate, 10.0, 1.0).is_none(), "{rate}");
            assert!(prescan_new(rate, 10.0, 1.0).is_null());
        }
        for (seconds, gain) in [(f32::NAN, f32::NAN), (-1.0, -1.0), (1e9, 1e9)] {
            let mut p = Prescan::new(RATE, seconds, gain).unwrap();
            let input = p.input().unwrap();
            for (i, x) in input.iter_mut().enumerate() {
                *x = [f32::NAN, f32::INFINITY, -1e9, 1e9, 0.5][i % 5];
            }
            p.push(usize::MAX);
            let out = p.finish(f32::NAN, f32::NAN);
            assert!(out.iter().all(|v| v.is_finite()), "{out:?}");
        }
        unsafe {
            prescan_free(core::ptr::null_mut());
            prescan_push(core::ptr::null_mut(), 10);
            assert!(prescan_input(core::ptr::null_mut()).is_null());
            assert!(prescan_finish(core::ptr::null_mut(), 1.0, 0.22).is_null());
        }
    }

    /// Flux and bass for the grid regression cases: deterministic, no FFT.
    fn grid_case(case: usize) -> (Vec<f32>, Vec<f32>) {
        let n = (90.0 * FPS) as usize;
        let mut seed = 427u32;
        let mut noise = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            f64::from(seed) / 4_294_967_296.0
        };
        let (mut flux, mut bass) = (vec![0.0f32; n], vec![0.0f32; n]);
        for i in 0..n {
            let t = frame_time(i);
            let hit = |period: f64, at: f64| ((t - at).rem_euclid(period)) < 1.0 / FPS;
            let (f, b) = match case {
                0 => (0.0, 0.0),                                   // silence
                1 => (if hit(2.0, 0.3) { 5.0 } else { 0.0 }, 0.0), // sparse clicks
                2 => {
                    // syncopation: 120 BPM, accents on the "and" of 2 and 4
                    let on = hit(0.5, 0.0) as u8 as f64;
                    let off = (hit(2.0, 0.75) || hit(2.0, 1.75)) as u8 as f64;
                    (
                        3.0 * on + 4.0 * off + 0.2 * noise(),
                        if hit(2.0, 0.0) { 0.8 } else { 0.1 * on },
                    )
                }
                3 => {
                    // beatless 25 s intro (slow noise), then 100 BPM
                    if t < 25.0 {
                        (0.5 * noise(), 0.05)
                    } else {
                        let beat = hit(0.6, 25.0);
                        (
                            (4.0 * beat as u8 as f64) + 0.3 * noise(),
                            if hit(2.4, 25.0) {
                                0.9
                            } else {
                                0.2 * beat as u8 as f32 as f64
                            },
                        )
                    }
                }
                _ => {
                    // 87 BPM with accented downbeats over light noise
                    let beat = hit(60.0 / 87.0, 0.2);
                    (
                        3.0 * beat as u8 as f64 + 0.4 * noise(),
                        if hit(4.0 * 60.0 / 87.0, 0.2) {
                            0.9
                        } else {
                            0.3 * beat as u8 as f64
                        },
                    )
                }
            };
            flux[i] = f as f32;
            bass[i] = b as f32;
        }
        (flux, bass)
    }

    #[test]
    fn fit_grid_replays_its_pre_optimisation_results_exactly() {
        let bits = |g: Option<Grid>| {
            g.map(|g| {
                [
                    g.period.to_bits(),
                    g.offset.to_bits(),
                    u64::from(g.fit.to_bits()),
                    u64::from(g.downbeat_confidence.to_bits()),
                ]
            })
        };
        let got: Vec<_> = (0..5)
            .map(|c| {
                let (f, b) = grid_case(c);
                bits(fit_grid(&f, &b))
            })
            .collect();
        assert_eq!(got, GRID_BITS);
    }

    /// fit_grid's results on grid_case 0..4 before the Step 5b caching (bit patterns of
    /// period, offset, fit, downbeat confidence), recorded from the pre-change code.
    const GRID_BITS: [Option<[u64; 4]>; 5] = [
        None,
        Some([4604179969008441218, 4599200555117757599, 1065353216, 0]),
        Some([
            4602678894232640702,
            4574929990665167515,
            1065353216,
            1063208401,
        ]),
        Some([
            4603579313918139643,
            4607224405445348410,
            1065353216,
            1061450688,
        ]),
        Some([
            4604387160979892077,
            4596700866649744010,
            1065353216,
            1059580406,
        ]),
    ];
}
