"""Synthesises "Tierra de Campos", the wheat field's own track (original, no samples).

Every sound is made here from sine waves, noise and simple filters, so the track
is the author's own work and can live in the repository. It is written for the
field's correspondence table, so each band has a clear job:

  - bass (wind gusts, tamboril, bass line) bends the wheat; a long gust section
    ends in near silence so the stalks are seen springing back;
  - mids (guitar strums) rattle the town sign;
  - highs (pandereta, larks, crickets) light the ears of wheat.

Style: a slow Castilian tune in D dorian with a dulzaina-like reed, guitar,
tamboril, pandereta and castanets, over the sounds of the place: wind, larks,
crickets, storks clattering on the church tower, a flock with its bells, a dog,
a tractor far away, cars passing on the road and the church bell.

Usage (needs numpy, scipy and ffmpeg on PATH):
    python scripts/make-field-track.py public/audio/tierra-de-campos.mp3
"""

import subprocess
import sys

import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR = 44100
BPM = 96
BEAT = 60 / BPM
BAR = 4 * BEAT
rng = np.random.default_rng(1979)

# Sections in bars (one bar = 2.5 s).
INTRO, A, B, GUSTS, REST, C, OUTRO = 4, 8, 8, 6, 1, 8, 4
TOTAL_BARS = INTRO + A + B + GUSTS + REST + C + OUTRO
N = int((TOTAL_BARS * BAR + 4) * SR)
L = np.zeros(N)
R = np.zeros(N)


def bar_t(bar, beat=0.0):
    return bar * BAR + beat * BEAT


def place(sig, t, pan=0.0, gain=1.0):
    """Adds a mono signal at time t (s) with equal-power panning (-1 left, 1 right)."""
    i = int(t * SR)
    if i < 0:
        sig, i = sig[-i:], 0
    if i >= N or len(sig) == 0:
        return
    sig = sig[: N - i] * gain
    angle = (pan + 1) * np.pi / 4
    L[i:i + len(sig)] += sig * np.cos(angle)
    R[i:i + len(sig)] += sig * np.sin(angle)


def band(sig, lo=None, hi=None, order=2):
    if lo and hi:
        sos = butter(order, [lo, hi], btype='band', fs=SR, output='sos')
    elif hi:
        sos = butter(order, hi, btype='low', fs=SR, output='sos')
    else:
        sos = butter(order, lo, btype='high', fs=SR, output='sos')
    return sosfilt(sos, sig)


def tt(dur):
    return np.arange(int(dur * SR)) / SR


def adsr(n, a=0.01, d=0.1, s=0.7, r=0.1):
    env = np.full(n, float(s))
    na, nd, nr = int(a * SR), int(d * SR), int(r * SR)
    na, nd = min(na, n), min(nd, max(0, n - na))
    env[:na] = np.linspace(0, 1, na)
    env[na:na + nd] = np.linspace(1, s, nd)
    if nr and n > nr:
        env[-nr:] *= np.linspace(1, 0, nr)
    return env


NOTE = {'C': -9, 'D': -7, 'E': -5, 'F': -4, 'G': -2, 'A': 0, 'B': 2}


def hz(name):
    return 440 * 2 ** ((NOTE[name[0]] + 12 * (int(name[1]) - 4)) / 12)


# ---- Instruments -------------------------------------------------------------

def reed(freq, dur):
    """Dulzaina-like double reed: a bright saw through two formants, with vibrato."""
    t = tt(dur)
    # Vibrato that comes in after the attack, and a small scoop up into each note.
    vib = (1 + 0.006 * np.sin(2 * np.pi * 5.4 * t) * np.clip(t / 0.25, 0, 1)) * (1 - 0.025 * np.exp(-t * 30))
    phase = np.cumsum(freq * vib) / SR
    saw = 2 * (phase % 1) - 1
    tone = band(saw, 900, 1500) * 1.2 + band(saw, 2200, 3200) * 0.7 + band(saw, 300, 600) * 0.5
    # Breath through the reed, loudest at the attack.
    breath = band(rng.uniform(-1, 1, len(t)), 1500, 6000) * (0.12 + 0.35 * np.exp(-t * 18))
    return (tone + breath) * adsr(len(t), 0.03, 0.12, 0.8, 0.08)


def pluck(freq, dur, bright=0.5):
    """Karplus-Strong string (guitar)."""
    n = int(dur * SR)
    period = SR / freq
    p = int(period)
    burst = band(rng.uniform(-1, 1, p), 80, 2000 + 4000 * bright)
    x = np.zeros(n)
    x[:p] = burst
    a = np.zeros(p + 2)
    a[0] = 1
    a[p] = -0.497
    a[p + 1] = -0.497
    return lfilter([1], a, x) * adsr(n, 0.002, 0.05, 1, 0.05)


def strum(chord, t0, down=True, gain=0.22):
    notes = chord if down else chord[::-1]
    for k, name in enumerate(notes):
        place(pluck(hz(name), 1.8, 0.6), t0 + k * 0.018, pan=0.35, gain=gain)


def bass(freq, dur):
    t = tt(dur)
    sig = np.sin(2 * np.pi * freq * t) + 0.25 * np.sin(4 * np.pi * freq * t)
    return sig * np.exp(-t * 2.2) * adsr(len(t), 0.005, 0.05, 1, 0.08)


def tamboril(t0, gain=0.9):
    t = tt(0.45)
    f = 60 + 70 * np.exp(-t * 28)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)
    skin = band(rng.uniform(-1, 1, len(t)), 150, 900) * np.exp(-t * 30) * 0.3
    place(body + skin, t0, pan=-0.1, gain=gain)


def pandereta(t0, gain=0.18):
    t = tt(0.16)
    jingle = band(rng.uniform(-1, 1, len(t)), 6000, 11000, 4) * np.exp(-t * 32)
    place(jingle, t0, pan=0.55, gain=gain)


def lark(t0, pan):
    for k in range(rng.integers(3, 7)):
        d = rng.uniform(0.05, 0.12)
        t = tt(d)
        f0, f1 = rng.uniform(3200, 4800), rng.uniform(4200, 6200)
        f = np.linspace(f0, f1, len(t))
        chirp = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * t / d)
        place(chirp, t0 + k * rng.uniform(0.09, 0.16), pan=pan, gain=0.08)


def crickets(t0, dur, gain=0.02):
    t = tt(dur)
    pulse = (np.sin(2 * np.pi * 28 * t) > 0.6) * (np.sin(2 * np.pi * 0.7 * t) > -0.2)
    sig = np.sin(2 * np.pi * 4600 * t) * band(pulse.astype(float), hi=200)
    place(sig * adsr(len(t), 1.5, 0.1, 1, 1.5), t0, pan=-0.6, gain=gain)


def bell(t0, freq=293.66, gain=0.16):
    """Distant church bell of Villalpando: inharmonic partials, long decay, dark."""
    t = tt(7)
    sig = np.zeros(len(t))
    for ratio, amp, decay in [(0.5, 0.6, 0.4), (1.0, 1.0, 0.55), (1.19, 0.5, 0.8), (1.5, 0.35, 0.9), (2.0, 0.4, 1.1), (2.74, 0.2, 1.6)]:
        sig += amp * np.sin(2 * np.pi * freq * ratio * t) * np.exp(-t * decay)
    place(band(sig, hi=2500) * adsr(len(t), 0.004, 0.1, 1, 0.5), t0, pan=-0.7, gain=gain)


def wind(t0, dur, low_gain, air_gain=0.03):
    """A gust: rumbling low noise (bass band) under a breathy hiss (highs)."""
    n = int(dur * SR)
    t = tt(dur)
    swell = np.sin(np.pi * t / dur) ** 1.6
    low = band(rng.uniform(-1, 1, n), 30, 140, 3) * 6
    air = band(rng.uniform(-1, 1, n), 1500, 5000)
    place(low * swell, t0, pan=0, gain=low_gain)
    place(air * swell, t0, pan=0.4 * np.sin(t0), gain=air_gain)


def storks(t0, pan=-0.5, gain=0.12):
    """Storks clattering their bills on the church tower: fast wooden clicks that
    speed up and slow down, with an echo off the stone."""
    t, k = 0.0, 0
    while t < 1.8:
        rate = 9 + 9 * np.sin(np.pi * t / 1.8)
        click = band(rng.uniform(-1, 1, int(0.018 * SR)), 700, 3200) * np.exp(-tt(0.018) * 220)
        for echo, g in [(0, 1), (0.11, 0.35)]:
            place(click, t0 + t + echo, pan=pan, gain=gain * g * (0.8 + 0.4 * rng.uniform()))
        t += 1 / rate
        k += 1


def sheep_bells(t0, dur, pan=0.6, gain=0.035):
    """A flock far away: small cowbell-like cencerros rung at random, and a baa now and then."""
    t = 0.0
    while t < dur:
        f = rng.uniform(900, 1700)
        d = tt(0.5)
        bell_tone = sum(a * np.sin(2 * np.pi * f * r * d) for r, a in [(1, 1), (1.47, 0.5), (2.09, 0.35), (2.56, 0.2)])
        place(band(bell_tone * np.exp(-d * 9), 500, 5000), t0 + t, pan=pan + rng.uniform(-0.15, 0.15), gain=gain)
        t += rng.uniform(0.15, 0.6)
    for _ in range(int(dur / 5)):
        d = tt(0.7)
        f0 = rng.uniform(250, 330)
        vib = 1 + 0.06 * np.sign(np.sin(2 * np.pi * 9 * d))  # the bleat's wobble
        saw = 2 * ((np.cumsum(f0 * vib) / SR) % 1) - 1
        baa = band(saw, 600, 900) + band(saw, 1100, 1500) * 0.6
        place(baa * adsr(len(d), 0.06, 0.1, 0.8, 0.25), t0 + rng.uniform(0, dur), pan=pan, gain=gain * 0.9)


def dog(t0, pan=-0.75, gain=0.05):
    """A farm dog barking twice, far off."""
    for k in range(2):
        d = tt(0.16)
        f = 420 * np.exp(-d * 4)
        saw = 2 * ((np.cumsum(f) / SR) % 1) - 1
        woof = band(saw, 400, 1400) * np.sin(np.pi * d / 0.16)
        place(band(woof, hi=2500), t0 + k * 0.32, pan=pan, gain=gain)


def car(t0, left_to_right=True, gain=0.5, dur=4.0):
    """A car passing on the road: engine hum and tyre roar that swell, pan across
    and drop in pitch as it goes by (Doppler). Plenty of bass: the wheat bends."""
    t = tt(dur)
    x = (t / dur - 0.5) * 2  # -1 .. 1, closest at the middle
    loud = 1 / (1 + 9 * x ** 2)
    doppler = 1 + 0.06 * -np.tanh(x * 3)
    engine = np.sin(2 * np.pi * np.cumsum(55 * doppler) / SR) + 0.5 * np.sin(2 * np.pi * np.cumsum(110 * doppler) / SR)
    roar = band(rng.uniform(-1, 1, len(t)), 60, 900, 3) * 2.5 + band(rng.uniform(-1, 1, len(t)), 900, 4000) * 0.4
    sig = (engine * 0.6 + roar) * loud
    step = int(0.05 * SR)
    for i in range(0, len(t), step):
        place(sig[i:i + step], t0 + i / SR, pan=float(np.clip(x[i] if left_to_right else -x[i], -0.9, 0.9)), gain=gain)


def tractor(t0, dur, gain=0.05):
    """A tractor working a field far away: a slow diesel putter, low and muffled."""
    t = tt(dur)
    putt = (np.sin(2 * np.pi * 7.5 * t) > 0.3).astype(float)
    sig = band(rng.uniform(-1, 1, len(t)) * band(putt, hi=40), 40, 300) * 3
    place(sig * adsr(len(t), 2, 0.1, 1, 2), t0, pan=0.8, gain=gain)


def castanets(t0, gain=0.12):
    d = tt(0.03)
    click = band(rng.uniform(-1, 1, len(d)), 2000, 7000) * np.exp(-d * 260)
    place(click, t0, pan=0.25, gain=gain)


# ---- The tune (original, D dorian) -------------------------------------------

MELODY = [
    [('A4', 1), ('A4', .5), ('G4', .5), ('F4', 1), ('E4', 1)],
    [('D4', 1.5), ('E4', .5), ('F4', 2)],
    [('G4', 1), ('A4', 1), ('B4', .5), ('A4', .5), ('G4', 1)],
    [('A4', 4)],
    [('C5', 1), ('B4', .5), ('A4', .5), ('G4', 1), ('F4', 1)],
    [('E4', 1), ('F4', .5), ('G4', .5), ('A4', 2)],
    [('G4', 1), ('F4', 1), ('E4', 1), ('C4', 1)],
    [('D4', 4)],
]
CHORDS = [
    ['D3', 'A3', 'D4', 'F4'], ['D3', 'A3', 'D4', 'F4'], ['G2', 'D3', 'G3', 'B3'], ['A2', 'E3', 'A3', 'C4'],
    ['C3', 'G3', 'C4', 'E4'], ['A2', 'E3', 'A3', 'C4'], ['C3', 'G3', 'C4', 'E4'], ['D3', 'A3', 'D4', 'F4'],
]
ROOTS = ['D2', 'D2', 'G1', 'A1', 'C2', 'A1', 'C2', 'D2']


def play_melody(first_bar, gain=0.16, octave_up=False):
    for b, notes in enumerate(MELODY):
        beat = 0.0
        for name, beats in notes:
            f = hz(name) * (2 if octave_up else 1)
            place(reed(f, beats * BEAT * 0.95), bar_t(first_bar + b, beat), pan=-0.15, gain=gain)
            beat += beats


def play_band(first_bar, drums=True, guitar=True, bassline=True, jingles=True, clacks=False):
    for b in range(8):
        t0 = bar_t(first_bar + b)
        if guitar:
            for beat, down in [(0, True), (1.5, False), (2, True), (3, False)]:
                strum(CHORDS[b], t0 + beat * BEAT, down)
        if bassline:
            for beat in (0, 2, 3.5):
                place(bass(hz(ROOTS[b]), BEAT * 1.4), t0 + beat * BEAT, gain=0.4)
        if drums:
            for beat in (0, 1.5, 2, 3):
                tamboril(t0 + beat * BEAT, gain=0.5 if beat in (0, 2) else 0.3)
        if clacks:
            # Castanets: the classic ria-pita roll on the last beat, single clicks on the others.
            for beat in (0, 1, 2, 2.5):
                castanets(t0 + beat * BEAT)
            for k in range(4):
                castanets(t0 + (3 + k / 8) * BEAT, gain=0.09)
        if jingles:
            for k in range(8):
                pandereta(t0 + k * BEAT / 2, gain=0.5 if k % 2 else 0.32)


# Ambience under the whole track: soft wind, crickets, a few larks.
total = TOTAL_BARS * BAR
for k in range(int(total / 6)):
    wind(k * 6 - 1, 8, low_gain=0.05, air_gain=0.015)
crickets(0, INTRO * BAR + 6)
crickets(bar_t(TOTAL_BARS - OUTRO) - 4, OUTRO * BAR + 6)
for k in range(14):
    lark(rng.uniform(0, total), pan=rng.uniform(-0.8, 0.8))

# The village and the land around the road.
storks(1.2)
dog(6.5)
sheep_bells(0.5, INTRO * BAR - 0.5)
tractor(0, INTRO * BAR + 4)
car(3.0, left_to_right=True, gain=0.45)

bar = 0
# Intro: the field, the bell far away.
bell(bar_t(0, 2))
bell(bar_t(2, 0))
bar += INTRO
# A: the tune alone over a drone, pandereta only (highs).
for b in range(A):
    place(band(reed(hz('D3'), BAR), hi=700), bar_t(bar + b), pan=0.2, gain=0.08)
play_melody(bar)
play_band(bar, drums=False, guitar=False, bassline=False, jingles=True)
bar += A
# B: the whole band.
play_melody(bar)
play_band(bar)
bar += B
# Gusts: wind takes over (bass), guitar answers (mids), then near silence.
for g in range(GUSTS):
    wind(bar_t(bar + g), BAR * 1.1, low_gain=1.6, air_gain=0.08)
    strum(CHORDS[[0, 3, 4, 7, 0, 7][g]], bar_t(bar + g, 2), gain=0.3)
car(bar_t(bar + 2), left_to_right=False, gain=0.55)  # a car goes by in the wind
storks(bar_t(bar + 4, 1), pan=-0.6, gain=0.09)
bar += GUSTS
bar += REST  # the stalks spring back in the quiet
# C: everything, the tune an octave up.
play_melody(bar, gain=0.13, octave_up=True)
play_melody(bar, gain=0.08)
play_band(bar, clacks=True)
bar += C
# Outro: the last chord, the bell and the field again.
strum(CHORDS[7], bar_t(bar), gain=0.3)
place(bass(hz('D2'), 3), bar_t(bar), gain=0.6)
bell(bar_t(bar, 2))
bell(bar_t(bar + 2, 0), gain=0.12)
storks(bar_t(bar + 1, 2), pan=-0.4, gain=0.1)
sheep_bells(bar_t(bar), OUTRO * BAR, pan=0.5)
dog(bar_t(bar + 3, 1), pan=0.7)

# Small room: a short exponential noise reverb.
# Open-air space: a short stereo reverb, a different decaying noise on each side,
# so the field sounds wide without washing the rhythm out.
from scipy.signal import fftconvolve  # noqa: E402
ir_t = tt(1.8)
ir_l = band(rng.uniform(-1, 1, len(ir_t)) * np.exp(-ir_t * 3.0), 200, 6000) * 0.016
ir_r = band(rng.uniform(-1, 1, len(ir_t)) * np.exp(-ir_t * 3.0), 200, 6000) * 0.016
L, R = L + fftconvolve(L, ir_l)[:N], R + fftconvolve(R, ir_r)[:N]

# Fade out the tail and write.
fade = int(3 * SR)
L[-fade:] *= np.linspace(1, 0, fade)
R[-fade:] *= np.linspace(1, 0, fade)
stereo = np.stack([L, R], axis=1)
stereo /= np.max(np.abs(stereo)) * 1.05
out = sys.argv[1]
pcm = (stereo * 32767).astype('<i2').tobytes()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-',
                '-af', 'loudnorm=I=-16:TP=-2.5:LRA=11,alimiter=limit=0.79:level=disabled', '-ar', str(SR), '-b:a', '160k', out], input=pcm, check=True)
print(f'{out}: {N / SR:.1f} s')
