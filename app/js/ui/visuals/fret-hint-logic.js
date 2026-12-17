// Нужен ли песне гриф на сцене и сколько на нём ладов.
import { parseSF } from '../../core/notes.js';

/** Сколько ладов на грифе для песни на уровне: 0 — ладов нет (грифа нет), иначе max(5, самый большой лад). */
export function hintFrets(song, level) {
  let max = 0;
  for (const bar of song?.bars?.[level] ?? []) {
    for (const n of bar) {
      if (n.rest || n.sf == null) continue;
      for (const sf of [].concat(n.sf)) max = Math.max(max, parseSF(sf).fret);
    }
  }
  return max > 0 ? Math.max(5, max) : 0;
}
