// Полоска отсчёта без DOM: клетки «1 и 2 и 3 и 4 и» на каждый такт счёта и где вступает затакт.

/** → [{beat, label, and, bar, entry}]: числа на долях, «и» на серединах; entry — клетка первой ноты затакта. */
export function countCells({ beatsPerBar, bars, pickupBeats = [] }) {
  const first = pickupBeats.length ? Math.floor(Math.min(...pickupBeats) * 2) / 2 : null;
  const out = [];
  for (let k = 0; k < beatsPerBar * bars * 2; k++) {
    const beat = k / 2, and = k % 2 === 1;
    out.push({ beat, label: and ? 'и' : String((Math.floor(beat) % beatsPerBar) + 1), and, bar: Math.floor(beat / beatsPerBar), entry: beat === first });
  }
  return out;
}

/** Клетка на доле cellBeat в момент beat: прошла | сейчас | впереди (клетка длится полдоли). */
export function cellState(cellBeat, beat) {
  return beat >= cellBeat + 0.5 ? 'past' : beat >= cellBeat ? 'now' : 'next';
}
