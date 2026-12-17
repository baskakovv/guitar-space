// Какие ноты звенят в ударе по нескольким струнам. Детектор высоты (pitch.js) ищет один период и аккорд не слышит;
// здесь меряем силу каждой ожидаемой ноты по её обертонам (алгоритм Гёрцеля с окном Ханна).
import { midiToFreq } from './notes.js';

const PARTIALS = [[1, 1], [2, 0.6], [3, 0.4]]; // номер обертона, вес
const CLASH = 0.03; // обертоны ближе 3 % друг к другу не различить кадром в 85 мс

function tone(buf, rate, freq) {
  const n = buf.length, w = (2 * Math.PI * freq) / rate, k = 2 * Math.cos(w);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) { const c = buf[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))) + k * a - b; b = a; a = c; }
  return Math.sqrt(Math.max(0, a * a + b * b - k * a * b)) / n;
}

/**
 * Сила ноты midi в кадре. masks — ноты, которые звучат в любом случае: обертоны, общие с ними, не считаем
 * (соль первой струны — это и второй обертон открытой третьей). Своих обертонов не осталось — null: такую ноту не измерить.
 */
export function noteLevel({ buf, rate }, midi, masks = []) {
  const f = midiToFreq(midi), taken = masks.flatMap((m) => [1, 2, 3, 4, 5, 6].map((h) => midiToFreq(m) * h));
  let sum = 0, weight = 0;
  for (const [h, w] of PARTIALS) {
    if (taken.some((t) => Math.abs(t / (f * h) - 1) < CLASH)) continue;
    sum += w * tone(buf, rate, f * h); weight += w;
  }
  return weight ? sum / weight : null;
}
