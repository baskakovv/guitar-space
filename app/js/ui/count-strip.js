// Полоска отсчёта над игровым полем: «1 и 2 и 3 и 4 и» на каждый такт счёта. Текущий счёт горит, пройденные гаснут;
// где вступает затакт — значок ноты. Ребёнок видит, сколько осталось до первой ноты, и может считать вслух.
import { h } from './screens.js';
import { countCells, cellState } from './count-strip-logic.js';

/** createCountStrip({beatsPerBar, bars, pickupBeats}) → {el, at(beat), destroy()}; beat — доля от начала счёта. */
export function createCountStrip({ beatsPerBar, bars, pickupBeats = [] }) {
  const cells = countCells({ beatsPerBar, bars, pickupBeats });
  const els = cells.map((c) => h('span', { class: `cnt-cell${c.and ? ' and' : ''}${c.entry ? ' entry' : ''}`, 'data-st': 'next' }, c.label));
  const groups = [];
  for (let b = 0; b < bars; b++) {
    if (b) groups.push(h('i', { class: 'cnt-sep', 'aria-hidden': 'true' }));
    groups.push(h('span', { class: 'cnt-bar' }, ...els.filter((_, i) => cells[i].bar === b)));
  }
  const el = h('div', { class: 'cnt', 'aria-hidden': 'true' }, ...groups);
  const total = beatsPerBar * bars;
  let shown = null;
  return {
    el,
    at(beat) {
      const key = beat >= total ? 'done' : beat < 0 ? 'wait' : String(Math.floor(beat * 2));
      if (key === shown) return;
      shown = key;
      el.dataset.done = key === 'done' ? '1' : '';
      cells.forEach((c, i) => { const st = cellState(c.beat, beat); if (els[i].dataset.st !== st) els[i].dataset.st = st; });
    },
    destroy() { el.remove(); },
  };
}
