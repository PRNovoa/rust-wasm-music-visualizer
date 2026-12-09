// Moods of the field: named settings of the same instrument, switched live with the
// same song. Each one only sets controls the listener can also move by hand, so a
// mood is a starting point, never a hidden mode. All values are Designed.
export const PRESETS = {
  tarde: {
    label: 'Summer evening breeze',
    note: 'A warm evening breeze: the bass bends the wheat and strong beats cross it.',
    strength: 3, smoothing: 0.22, gusts: true, pigeons: true, wind: 'abrego', season: 'july',
  },
  tormenta: {
    label: 'Summer storm',
    note: 'The cierzo comes down from the north: the wheat answers fast and every hit throws a gust.',
    strength: 4.6, smoothing: 0.12, gusts: true, pigeons: true, wind: 'cierzo', season: 'july',
  },
  siembra: {
    label: 'Sowing: the song grows the field',
    note: 'The field has just been sown: play a whole song and watch it ripen from green to gold.',
    strength: 2.2, smoothing: 0.3, gusts: true, pigeons: false, wind: 'abrego', season: 'sown',
  },
  calma: {
    label: 'Calm: mostly light',
    note: 'Hardly any wind: the music shows in the light and in a gentle sway.',
    strength: 1, smoothing: 0.6, gusts: false, pigeons: false, wind: 'solano', season: 'july',
  },
};
export const DEFAULT_PRESET = 'tarde';
// Unknown names fall back to the default mood instead of leaving the field half-set.
export function preset(name) {
  return Object.hasOwn(PRESETS, name) ? PRESETS[name] : PRESETS[DEFAULT_PRESET];
}
// Does the field still match this mood? (Moving one of its controls makes it your own.)
export function matchesPreset(name, current) {
  const p = preset(name);
  return Math.abs(p.strength - current.strength) < 1e-6 && Math.abs(p.smoothing - current.smoothing) < 1e-6
    && p.gusts === current.gusts && p.pigeons === current.pigeons && p.wind === current.wind && p.season === current.season;
}
