// Музыкальная теория: ноты, струны, цвета.
export const NOTE_COLORS = { C: '#ff4d4d', D: '#ff9f1c', E: '#ffd60a', F: '#3ddc84', G: '#4cc9f0', A: '#3a6df0', B: '#9b5de5' };
export const SOLFEGE = { C: 'до', D: 'ре', E: 'ми', F: 'фа', G: 'соль', A: 'ля', B: 'си' };

const NAMES = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
const SHARPS = [false, true, false, true, false, false, true, false, true, false, true, false];

export const OPEN_STRINGS = [
  { string: 1, midi: 64, name: 'E4' },
  { string: 2, midi: 59, name: 'B3' },
  { string: 3, midi: 55, name: 'G3' },
  { string: 4, midi: 50, name: 'D3' },
  { string: 5, midi: 45, name: 'A2' },
  { string: 6, midi: 40, name: 'E2' },
];

export function midiToFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
export function freqToMidi(freq) { return 69 + 12 * Math.log2(freq / 440); }

export function midiToName(midi) {
  const pc = ((midi % 12) + 12) % 12;
  const letter = NAMES[pc];
  const sharp = SHARPS[pc];
  const octave = Math.floor(midi / 12) - 1;
  return { letter, sharp, octave, latin: `${letter}${sharp ? '#' : ''}${octave}`, solfege: SOLFEGE[letter], color: NOTE_COLORS[letter] };
}

export function parseSF(sf) {
  const m = /^([1-6])-(\d{1,2})$/.exec(String(sf));
  if (!m) throw new Error(`Неверный формат струна-лад: ${sf}`);
  return { string: Number(m[1]), fret: Number(m[2]) };
}

export function sfToMidi(sf) {
  const { string, fret } = parseSF(sf);
  return OPEN_STRINGS[string - 1].midi + fret;
}

export function stringColor(string) {
  const open = OPEN_STRINGS[string - 1];
  if (!open) throw new Error(`Нет струны ${string}`);
  return midiToName(open.midi).color;
}
