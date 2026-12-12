// Шесть струн крупно: 1-я сверху (тонкая), 6-я снизу (толстая), подписи — цифры, ноты или зверюшки.
import { stringColor } from '../../core/notes.js';
import { stringY, stringWidth, STRING_NAMES } from './geometry.js';
import { s } from './svg.js';

// Зверюшки совпадают с репликами common.stringNames (комарик, птичка, зайка, лисичка, волк, медведь).
export const STRING_ANIMALS = {
  1: { emoji: '🦟', name: 'комарик' }, 2: { emoji: '🐦', name: 'птичка' }, 3: { emoji: '🐰', name: 'зайка' },
  4: { emoji: '🦊', name: 'лисичка' }, 5: { emoji: '🐺', name: 'волк' }, 6: { emoji: '🐻', name: 'медведь' },
};

const W = 1000, H = 420, PAD = 36, X0 = 330, X1 = 970;

export function renderStrings(el, opts = {}) {
  const labels = opts.labels ?? 'numbers';
  let highlight = opts.highlight ?? [];
  const onString = opts.onString;
  const svg = s('svg', { class: 'vz-svg vz-strings', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Шесть струн гитары' });
  svg.append(s('rect', { x: 8, y: 8, width: W - 16, height: H - 16, rx: 34, fill: 'rgba(8,12,44,.72)', stroke: 'rgba(126,240,217,.35)', 'stroke-width': 3 }));
  const groups = new Map();

  for (let n = 1; n <= 6; n++) {
    const y = stringY(n, H, PAD + 6);
    const color = stringColor(n);
    const g = s('g', { class: 'vz-string', 'data-string': n, style: 'cursor:pointer' });
    const w = stringWidth(n) * 1.7;
    g.append(
      s('rect', { x: 20, y: y - 29, width: W - 40, height: 58, fill: 'transparent' }),
      s('line', { class: 'vz-glow', x1: X0, y1: y, x2: X1, y2: y, stroke: color, 'stroke-width': w + 12, 'stroke-linecap': 'round', opacity: 0 }),
      s('line', { class: 'vz-line', x1: X0, y1: y, x2: X1, y2: y, stroke: color, 'stroke-width': w, 'stroke-linecap': 'round' }));
    // подпись слева
    const lab = s('g', { class: 'vz-lab' });
    lab.append(
      s('circle', { cx: 58, cy: y, r: 24, fill: color }),
      s('text', { x: 58, y: y + 10, 'text-anchor': 'middle', 'font-size': 30, 'font-weight': 800, fill: '#0b1030', text: String(n) }));
    if (labels === 'animals') {
      const a = STRING_ANIMALS[n];
      lab.append(
        s('text', { x: 110, y: y + 14, 'font-size': 42, text: a.emoji }),
        s('text', { x: 172, y: y + 11, 'font-size': 32, 'font-weight': 700, fill: '#fff', text: a.name }));
    } else if (labels === 'names') {
      lab.append(s('text', { x: 110, y: y + 12, 'font-size': 36, 'font-weight': 800, fill: color, text: STRING_NAMES[n] }));
    }
    if (labels === 'none') lab.replaceChildren();
    g.append(lab);
    g.addEventListener('click', () => { flash(n, 'demo'); onString?.(n); });
    groups.set(n, g);
    svg.append(g);
  }

  function paint() {
    const any = highlight.length > 0;
    for (const [n, g] of groups) {
      const on = highlight.includes(n);
      g.classList.toggle('on', on);
      g.classList.toggle('dim', any && !on);
      g.querySelector('.vz-glow').setAttribute('opacity', on ? 0.55 : 0);
    }
  }

  const timers = new Map();
  function flash(n, kind = 'hit') {
    const g = groups.get(n);
    if (!g) return;
    g.classList.remove('flash-hit', 'flash-wrong', 'flash-demo');
    void g.getBoundingClientRect();
    g.classList.add(`flash-${kind}`);
    clearTimeout(timers.get(n));
    timers.set(n, setTimeout(() => g.classList.remove(`flash-${kind}`), 900));
  }

  paint();
  el.replaceChildren(svg);
  return {
    flash,
    setHighlight(h) { highlight = h ?? []; paint(); },
    destroy() { timers.forEach(clearTimeout); svg.remove(); },
  };
}
