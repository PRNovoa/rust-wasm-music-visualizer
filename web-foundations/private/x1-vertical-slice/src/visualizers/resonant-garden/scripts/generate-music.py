"""Build the garden's own music, "Meadow dance": an original tune, synthesized here.
No recording, no sample and no dependency: only Python's standard library.

Designed: D Dorian, six eighths to the bar, 24 bars of 1.5 s, 36 s, at 24 kHz. It is
made to loop: whatever rings past the end is folded back onto the beginning.

The instruments are chosen so that each of the garden's three registers has work:
  low  (35-250 Hz)    a drone on D and A, a frame drum, and a bourdon string with it
  mid  (250-2000 Hz)  a plucked string, and a pipe an octave above it
  high (2-10 kHz)     jingles and a small bell
The first eight bars are the string over drone and drum, the next eight add the pipe,
and the last eight give the tune to the pipe and double the jingles.

How loud each part is was set by measuring, not by ear: the page's analyser has to read
enough in every register for the plants to move (see docs/evidence/setting.md).
"""
import math
import random
import struct
import wave
from pathlib import Path

RATE = 24000
EIGHTH = 0.25
BAR = 6 * EIGHTH
BARS = 24
TOTAL = round(RATE * BAR * BARS)
SEMITONES = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}

mix = [0.0] * TOTAL
noise = random.Random(7)


def hz(name):
    """'A4' is 440 Hz. D Dorian has no sharps or flats, so names are a letter and an octave."""
    midi = 12 * (int(name[1]) + 1) + SEMITONES[name[0]]
    return 440 * 2 ** ((midi - 69) / 12)


def add(samples, start, gain):
    """Mix a sound in at `start` seconds. What runs past the end wraps round to the start."""
    first = round(start * RATE)
    for offset, value in enumerate(samples):
        mix[(first + offset) % TOTAL] += value * gain


def pluck(frequency, seconds):
    """A plucked string (Karplus-Strong): a burst of noise going round a delay that averages it away."""
    period = max(2, round(RATE / frequency))
    line = [noise.uniform(-1, 1) for _ in range(period)]
    count = round(seconds * RATE)
    fade = round(0.03 * RATE)
    out = []
    index = 0
    previous = 0.0
    for n in range(count):
        current = line[index]
        line[index] = 0.997 * 0.5 * (current + previous)
        previous = current
        index += 1
        if index == period:
            index = 0
        out.append(current * min(1, (count - n) / fade))
    return out


def pipe(frequency, seconds):
    """A small pipe: a tone with two overtones, a little breath, and vibrato once the note has settled."""
    out = []
    phase = 0.0
    for n in range(round(seconds * RATE)):
        time = n / RATE
        vibrato = 1 + 0.004 * math.sin(math.tau * 5.2 * time) * min(1, time / 0.25)
        phase += math.tau * frequency * vibrato / RATE
        envelope = min(1, time / 0.05, (seconds - time) / 0.07)
        tone = math.sin(phase) + 0.3 * math.sin(2 * phase) + 0.1 * math.sin(3 * phase)
        out.append(envelope * (tone + noise.uniform(-1, 1) * 0.03))
    return out


def thump():
    """The skin of a frame drum struck in the middle: a low tone that falls and dies quickly."""
    out = []
    phase = 0.0
    for n in range(round(0.7 * RATE)):
        time = n / RATE
        phase += math.tau * (55 + 40 * math.exp(-time * 30)) / RATE
        out.append(math.sin(phase) * math.exp(-time * 6) + noise.uniform(-1, 1) * 0.25 * math.exp(-time * 200))
    return out


def rattle(seconds, rate_of_decay, passes):
    """Noise with its low part taken out `passes` times: once is the rim of the drum, twice is jingles."""
    out = []
    kept = [0.0] * passes
    for n in range(round(seconds * RATE)):
        value = noise.uniform(-1, 1)
        for stage in range(passes):
            value, kept[stage] = (value - kept[stage]) * 0.5, value
        out.append(value * math.exp(-n / RATE * rate_of_decay))
    return out


def bell(frequency):
    """A small bell: three partials that are not whole multiples of each other."""
    return [
        math.exp(-n / RATE * 3.5) * sum(
            math.sin(math.tau * frequency * ratio * n / RATE) / (index + 1)
            for index, ratio in enumerate((1, 2.76, 4.07))
        )
        for n in range(round(1.2 * RATE))
    ]


def drone(frequency):
    """A held note with four harmonics, swelling slowly. Its pitch is nudged to fit the loop a whole number of times."""
    exact = round(frequency * BAR * BARS) / (BAR * BARS)
    return [
        (0.85 + 0.15 * math.sin(math.tau * n / RATE / 3))
        * sum(math.sin(math.tau * exact * harmonic * n / RATE) / harmonic for harmonic in (1, 2, 3, 4))
        for n in range(TOTAL)
    ]


# The tune, bar by bar: each note is a name and how many eighths it lasts.
TUNE_A = [
    [('D4', 2), ('E4', 1), ('F4', 2), ('G4', 1)],
    [('A4', 3), ('F4', 2), ('E4', 1)],
    [('D4', 2), ('F4', 1), ('E4', 2), ('C4', 1)],
    [('D4', 3), ('A3', 3)],
    [('A4', 2), ('B4', 1), ('C5', 2), ('A4', 1)],
    [('G4', 3), ('E4', 2), ('F4', 1)],
    [('G4', 2), ('F4', 1), ('E4', 2), ('D4', 1)],
    [('D4', 6)],
]
TUNE_B = [
    [('D5', 2), ('C5', 1), ('A4', 2), ('C5', 1)],
    [('D5', 3), ('F5', 2), ('E5', 1)],
    [('D5', 2), ('C5', 1), ('B4', 2), ('A4', 1)],
    [('G4', 3), ('A4', 3)],
    [('F4', 2), ('G4', 1), ('A4', 2), ('C5', 1)],
    [('B4', 2), ('A4', 1), ('G4', 2), ('E4', 1)],
    [('F4', 2), ('E4', 1), ('D4', 2), ('C4', 1)],
    [('D4', 6)],
]
# The chord under each bar, as the four strings picked in turn.
CHORDS = {
    'Dm': ('D3', 'A3', 'D4', 'F4'), 'C': ('C3', 'G3', 'C4', 'E4'), 'Am': ('A2', 'E3', 'A3', 'C4'),
    'G': ('G2', 'D3', 'G3', 'B3'), 'F': ('F2', 'C3', 'F3', 'A3'), 'Em': ('E2', 'B2', 'E3', 'G3'),
}
UNDER_A = ['Dm', 'Dm', 'C', 'Dm', 'Am', 'C', 'G', 'Dm']
UNDER_B = ['Dm', 'Dm', 'G', 'Am', 'F', 'Em', 'C', 'Dm']
PICKING = (0, 1, 2, 3, 2, 1)


def up(name, octaves):
    return f'{name[0]}{int(name[1]) + octaves}'


def play(tune, first_bar, instrument, octaves, gain, ring):
    """Play a tune from a bar on. `ring` is how much longer than written each note sounds."""
    for bar, notes in enumerate(tune):
        eighth = 0
        for name, length in notes:
            start = (first_bar + bar) * BAR + eighth * EIGHTH
            add(instrument(hz(up(name, octaves)), length * EIGHTH * ring), start, gain)
            eighth += length


for bar in range(BARS):
    section = bar // 8
    chord = CHORDS[(UNDER_B if section == 2 else UNDER_A)[bar % 8]]
    for eighth, string in enumerate(PICKING):
        add(pluck(hz(chord[string]), 0.9), bar * BAR + eighth * EIGHTH, 0.2 if section < 2 else 0.26)
    # The drum: the middle of the skin on the first and fourth eighths, the rim between them.
    add(thump(), bar * BAR, 0.9)
    add(thump(), bar * BAR + 3 * EIGHTH, 0.4 if section == 0 else 0.65)
    # The bourdon: the lowest string of the chord again, an octave down, with each stroke of the drum.
    for eighth in (0, 3):
        add(pluck(hz(up(chord[0], -1)), 0.7), bar * BAR + eighth * EIGHTH, 0.45)
    for eighth in (2, 5):
        add(rattle(0.08, 45, 1), bar * BAR + eighth * EIGHTH, 0.25 if section == 0 else 0.45)
    # Jingles: on the off beats, quietly at first, then louder, then twice as many.
    for eighth in ((1, 2, 4, 5) if section == 2 else (2, 5)):
        add(rattle(0.16, 22, 2), bar * BAR + eighth * EIGHTH, 0.6 if section == 0 else 1.1)
    if bar % 4 == 0:
        add(bell(hz('D7')), bar * BAR, 0.22)

play(TUNE_A, 0, pluck, 0, 0.75, 1.6)
play(TUNE_A, 8, pluck, 0, 0.6, 1.6)
play(TUNE_A, 8, pipe, 1, 0.3, 0.95)
play(TUNE_B, 16, pipe, 0, 0.42, 0.95)
play(TUNE_B, 16, pluck, -1, 0.4, 1.6)
for name, gain in (('D2', 0.14), ('A2', 0.1)):
    add(drone(hz(name)), 0, gain)

# Two soft echoes, as from the walls of a hall, also folded round the loop.
dry = mix[:]
for delay, gain in ((0.21, 0.2), (0.37, 0.11)):
    shift = round(delay * RATE)
    for index in range(TOTAL):
        mix[index] += dry[index - shift] * gain

# Bring the piece to an even loudness, then round off the peaks as tape does, so that it can be
# loud enough to move the garden without ever clipping. LOUDNESS is the root mean square aimed at.
LOUDNESS = 0.3
level = math.sqrt(sum(value * value for value in mix) / TOTAL)
frames = bytearray()
for value in mix:
    frames.extend(struct.pack('<h', round(math.tanh(value / level * LOUDNESS) * 0.95 * 32767)))
with wave.open(str(Path(__file__).resolve().parents[1] / 'public/audio/meadow-dance.wav'), 'wb') as output:
    output.setnchannels(1)
    output.setsampwidth(2)
    output.setframerate(RATE)
    output.writeframes(frames)
