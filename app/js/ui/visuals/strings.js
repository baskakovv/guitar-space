// Шесть струн крупно: 1-я сверху (тонкая), 6-я снизу (толстая), подписи — цифры, ноты или зверюшки.
// opts: {labels, highlight, pulse, compact, onString}. compact — низкая «широкая» версия для маленькой сцены.
import { stringColor } from '../../core/notes.js';
import { stringY, stringWidth, STRING_NAMES, ANIMALS } from './geometry.js';
import { s } from './svg.js';

const W = 1000, X1 = 970;

export function renderStrings(el, opts = {}) {
  const labels = opts.labels ?? 'numbers';
  const compact = Boolean(opts.compact);
  const H = compact ? 270 : 420;
  const PAD = compact ? 34 : 42;
  const X0 = 330;
  const FS = compact ? 32 : 32;
  const R = compact ? 19 : 24;
  let highlight = opts.highlight ?? [];
  let pulse = opts.pulse;
  const onString = opts.onString;
  const svg = s('svg', { class: 'vz-svg vz-strings', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Шесть струн гитары' });
  svg.append(s('rect', { x: 8, y: 8, width: W - 16, height: H - 16, rx: 34, fill: 'rgba(8,12,44,.78)', stroke: 'rgba(126,240,217,.4)', 'stroke-width': 3 }));
  const groups = new Map();

  for (let n = 1; n <= 6; n++) {
    const y = stringY(n, H, PAD);
    const color = stringColor(n);
    const w = stringWidth(n) * 1.5;
    const g = s('g', { class: 'vz-string', 'data-string': n, style: 'cursor:pointer' });
    const glow = s('line', { class: 'vz-glow', x1: X0, y1: y, x2: X1, y2: y, stroke: '#ffe27a', 'stroke-width': w + 14, 'stroke-linecap': 'round', opacity: 0 });
    glow.append(s('animate', { attributeName: 'stroke-width', values: `${w + 8};${w + 18};${w + 8}`, dur: '1.1s', repeatCount: 'indefinite' }));
    g.append(
      s('rect', { x: 20, y: y - (H - 2 * PAD) / 10 - 2, width: W - 40, height: (H - 2 * PAD) / 5 + 4, fill: 'transparent' }),
      glow,
      s('line', { class: 'vz-flash', x1: X0, y1: y, x2: X1, y2: y, stroke: '#fff', 'stroke-width': w + 12, 'stroke-linecap': 'round', opacity: 0 }),
      s('line', { class: 'vz-line', x1: X0, y1: y, x2: X1, y2: y, stroke: color, 'stroke-width': w, 'stroke-linecap': 'round' }));
    const lab = s('g', { class: 'vz-lab' });
    if (labels !== 'none') {
      lab.append(
        s('circle', { cx: 56, cy: y, r: R, fill: color, stroke: '#fff', 'stroke-width': 3 }),
        s('text', { x: 56, y: y + FS * 0.34, 'text-anchor': 'middle', 'font-size': FS, 'font-weight': 800, fill: '#0b1030', text: String(n) }));
      if (labels === 'animals') {
        const a = ANIMALS[n];
        lab.append(
          s('text', { x: 100, y: y + FS * 0.42, 'font-size': FS + 10, text: a.emoji }),
          s('text', { x: 164, y: y + FS * 0.36, 'font-size': FS, 'font-weight': 700, fill: '#fff', text: a.name }));
      } else if (labels === 'names') {
        lab.append(s('text', { x: 100, y: y + FS * 0.36, 'font-size': FS + 4, 'font-weight': 800, fill: color, stroke: '#0b1030', 'stroke-width': 4, 'paint-order': 'stroke', text: STRING_NAMES[n] }));
      }
    }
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
      // гаснет только линия, подписи остаются яркими
      g.querySelector('.vz-line').setAttribute('opacity', any && !on ? 0.38 : 1);
      g.querySelector('.vz-lab').setAttribute('opacity', any && !on ? 0.8 : 1);
      g.querySelector('.vz-glow').setAttribute('opacity', on || n === pulse ? 0.75 : 0);
    }
  }

  const FLASH = { hit: '#3ddc84', wrong: '#ff6b6b', demo: '#ffffff' };
  const timers = new Map();
  function flash(n, kind = 'hit') {
    const g = groups.get(n);
    if (!g) return;
    const f = g.querySelector('.vz-flash');
    f.setAttribute('stroke', FLASH[kind] ?? FLASH.demo);
    g.classList.remove('flash');
    void g.getBoundingClientRect();
    g.classList.add('flash');
    clearTimeout(timers.get(n));
    timers.set(n, setTimeout(() => g.classList.remove('flash'), 900));
  }

  paint();
  el.replaceChildren(svg);
  return {
    flash,
    setHighlight(h) { highlight = h ?? []; paint(); },
    setPulse(n) { pulse = n; paint(); },
    destroy() { timers.forEach(clearTimeout); svg.remove(); },
  };
}
