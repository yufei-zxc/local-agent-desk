export const NOTES_SHARP = Object.freeze(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']);
export const NOTES_FLAT = Object.freeze(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']);

function formulas(rows) {
  return Object.freeze(Object.fromEntries(rows.map(({ id, intervals, ...fields }) => [
    id, Object.freeze({ id, ...fields, intervals: Object.freeze(intervals) }),
  ])));
}

export const CHORD_FORMULAS = formulas([
  { id: 'maj', name: '大三和弦', symbol: '', intervals: [0, 4, 7], feel: '明亮、稳定，带着开阔的愉悦感' },
  { id: 'min', name: '小三和弦', symbol: 'm', intervals: [0, 3, 7], feel: '柔和、内敛，带着淡淡的忧郁' },
  { id: 'dim', name: '减三和弦', symbol: 'dim', intervals: [0, 3, 6], feel: '紧张、不安，期待下一个和弦的解决' },
  { id: 'aug', name: '增三和弦', symbol: 'aug', intervals: [0, 4, 8], feel: '神秘、飘浮，像一个未完的问句' },
  { id: 'sus2', name: '挂二和弦', symbol: 'sus2', intervals: [0, 2, 7], feel: '通透、轻盈，留有想象的空间' },
  { id: 'sus4', name: '挂四和弦', symbol: 'sus4', intervals: [0, 5, 7], feel: '舒展、悬而未决，带有向前的动力' },
  { id: 'maj7', name: '大七和弦', symbol: 'maj7', intervals: [0, 4, 7, 11], feel: '温暖、柔和，带有梦幻的爵士色彩' },
  { id: '7', name: '属七和弦', symbol: '7', intervals: [0, 4, 7, 10], feel: '鲜明、富有张力，有回归主和弦的倾向' },
  { id: 'm7', name: '小七和弦', symbol: 'm7', intervals: [0, 3, 7, 10], feel: '细腻、松弛，带有微微的感伤' },
  { id: 'add9', name: '加九和弦', symbol: 'add9', intervals: [0, 4, 7, 14], feel: '清澈、宽广，带有闪烁的明亮感' },
]);

export const SCALE_FORMULAS = formulas([
  { id: 'major', name: '自然大调', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', name: '自然小调', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'majorPentatonic', name: '大调五声', intervals: [0, 2, 4, 7, 9], parent: 'major' },
  { id: 'minorPentatonic', name: '小调五声', intervals: [0, 3, 5, 7, 10], parent: 'minor' },
  { id: 'blues', name: '布鲁斯', intervals: [0, 3, 5, 6, 7, 10], parent: 'minor' },
  { id: 'dorian', name: '多利亚', intervals: [0, 2, 3, 5, 7, 9, 10] },
]);

export const CHORD_PROGRESSIONS = Object.freeze(Object.fromEntries([
  ['I-V-vi-IV', '流行四和弦', 'major'],
  ['ii-V-I', '爵士终止', 'major'],
  ['i-VI-III-VII', '史诗小调', 'minor'],
  ['I-vi-IV-V', '经典抒情', 'major'],
].map(([id, name, scaleId]) => [id, Object.freeze({
  id, name, scaleId, degrees: Object.freeze(id.split('-')),
})])));

// Clockwise from C. Positive signatures are sharps, negative ones are flats.
export const CIRCLE_OF_FIFTHS = Object.freeze([
  ['C', 'Am', 0], ['G', 'Em', 1], ['D', 'Bm', 2], ['A', 'F#m', 3],
  ['E', 'C#m', 4], ['B', 'G#m', 5], ['F#', 'D#m', 6], ['Db', 'Bbm', -5],
  ['Ab', 'Fm', -4], ['Eb', 'Cm', -3], ['Bb', 'Gm', -2], ['F', 'Dm', -1],
].map(([major, minor, accidentals]) => Object.freeze({ major, minor, accidentals })));

function checkRoot(rootIndex) {
  if (!Number.isInteger(rootIndex) || rootIndex < 0 || rootIndex > 11) {
    throw new RangeError('根音索引必须是 0 到 11 之间的整数');
  }
}

export function lookupCircleEntry(rootIndex) {
  checkRoot(rootIndex);
  // Seven is its own inverse modulo 12: convert chromatic order to fifths.
  const index = (rootIndex * 7) % 12;
  return {
    ...CIRCLE_OF_FIFTHS[index],
    fifth: CIRCLE_OF_FIFTHS[(index + 1) % 12].major,
    fourth: CIRCLE_OF_FIFTHS[(index + 11) % 12].major,
  };
}

function pitches(rootIndex, formula, spelling) {
  checkRoot(rootIndex);
  if (!formula?.intervals) throw new RangeError('Unknown formula');
  const names = spelling === 'flat' ? NOTES_FLAT : NOTES_SHARP;
  const midi = formula.intervals.map(offset => 60 + rootIndex + offset);
  return { rootIndex, notes: midi.map(pitch => names[pitch % 12]), midi };
}

export function buildChord(rootIndex, qualityId, spelling = 'sharp') {
  const formula = CHORD_FORMULAS[qualityId];
  const chord = pitches(rootIndex, formula, spelling);
  return { ...chord, qualityId, symbol: chord.notes[0] + formula.symbol };
}

export function invertChordMidis(midis, inversion) {
  if (!Array.isArray(midis) || midis.length < 3) {
    throw new TypeError('请提供至少包含三个音的 MIDI 数组');
  }
  const max = Math.min(3, midis.length - 1);
  if (!Number.isInteger(inversion) || inversion < 0 || inversion > max) {
    throw new RangeError(`转位必须是 0 到 ${max} 之间的整数，0 表示原位`);
  }
  const ascending = (a, b) => a - b;
  const voices = Array.from(midis, pitch => {
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) {
      throw new RangeError('MIDI 音高必须是 0 到 127 之间的整数');
    }
    return pitch;
  }).sort(ascending);
  // A raised bass can fall below the ninth in an open voicing such as add9.
  for (let i = 0; i < inversion; i++) {
    voices[0] += 12;
    voices.sort(ascending);
  }
  return voices.map(pitch => transposePitch(pitch, 0));
}

const DEGREES = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function buildScale(rootIndex, scaleId, spelling = 'sharp') {
  const formula = SCALE_FORMULAS[scaleId];
  const scale = pitches(rootIndex, formula, spelling);
  const degrees = formula.intervals.map(offset => DEGREES[offset]);

  // Stack alternate degrees in the seven-note mode, crossing the octave at VII.
  const triadScaleId = formula.parent ?? scaleId;
  const steps = SCALE_FORMULAS[triadScaleId].intervals;
  const at = i => steps[i % 7] + 12 * Math.floor(i / 7);
  const triads = steps.map((step, i) => {
    const third = at(i + 2) - step;
    const fifth = at(i + 4) - step;
    const quality = fifth === 6 ? 'dim' : third === 3 ? 'min' : 'maj';
    const degree = quality === 'maj' ? ROMAN[i] : ROMAN[i].toLowerCase() + (quality === 'dim' ? '°' : '');
    return { ...buildChord((rootIndex + step) % 12, quality, spelling), degree };
  });
  return { ...scale, scaleId, degrees, triadScaleId, triads };
}

export function resolveProgression(rootIndex, progressionId, accidental) {
  if (typeof progressionId !== 'string' || !Object.hasOwn(CHORD_PROGRESSIONS, progressionId)) {
    throw new RangeError('未知的和弦进行，请选择已有的进行模板');
  }
  const { scaleId, degrees } = CHORD_PROGRESSIONS[progressionId];
  checkRoot(rootIndex);
  // With no explicit preference use the key signature of the relative major.
  if (accidental === undefined) {
    const majorRoot = scaleId === 'minor' ? (rootIndex + 3) % 12 : rootIndex;
    accidental = lookupCircleEntry(majorRoot).accidentals < 0 ? 'flat' : 'sharp';
  } else if (accidental !== 'sharp' && accidental !== 'flat') {
    throw new RangeError('升降记号请选择 sharp 或 flat');
  }
  const { triads } = buildScale(rootIndex, scaleId, accidental);
  return degrees.map(degree => triads.find(chord => chord.degree === degree));
}

export function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function transposePitch(midi, semitones) {
  if (!Number.isFinite(midi) || !Number.isFinite(semitones)) {
    throw new TypeError('Pitch and transposition must be finite numbers');
  }
  return Math.max(24, Math.min(108, midi + semitones));
}
