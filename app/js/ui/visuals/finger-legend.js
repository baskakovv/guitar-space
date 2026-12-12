// Легенда «Пальцы»: p i m a (и 1–4, если участвует левая рука) всегда на виду, с цветом и именем.
// Текущий палец яркий, остальные пальцы упражнения обычные, лишние приглушены; играющий сейчас пульсирует; нажатие → onExplain(key).
import { fingerStyle, RIGHT_KEYS, LEFT_KEYS } from './finger-style.js';

/** Ряды легенды: правая рука, при left — ещё левая. */
export function legendRows(left = false) { return left ? [RIGHT_KEYS, LEFT_KEYS] : [RIGHT_KEYS]; }

/** Множество ключей-строк ярких пальцев по спецификациям шага: 'p', 'im' → i, m; числа 1–4. */
export function legendActive(specs) {
  const out = new Set();
  for (const sp of [].concat(specs ?? [])) {
    if (typeof sp === 'number') out.add(String(sp));
    else for (const ch of String(sp)) out.add(ch);
  }
  return out;
}

/**
 * Состояние чипов: текущий палец шага — 'cur' (яркий), пальцы упражнения — 'used' (обычные), остальные — 'dim'.
 * → Map ключ → {level, play}. Чистая функция (тестируется без DOM).
 */
export function legendState(keys, { current = null, used = [], playing = null } = {}) {
  const cur = legendActive(current), use = legendActive(used);
  const out = new Map();
  for (const k of keys.map(String)) {
    out.set(k, { level: cur.has(k) ? 'cur' : use.has(k) ? 'used' : 'dim', play: playing != null && String(playing) === k });
  }
  return out;
}

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * createFingerLegend(el, {left=false, onExplain(key), active=[]}) →
 *  {setActive(current, used?), setPlaying(key|null), showLeft(bool), destroy()}
 */
export function createFingerLegend(el, { left = false, onExplain, active = [] } = {}) {
  const root = h('div', 'fl');
  const chips = new Map();
  const rowEls = [];
  const build = showLeft => {
    root.replaceChildren(); chips.clear(); rowEls.length = 0;
    for (const keys of legendRows(showLeft)) {
      const row = h('div', 'fl-row');
      for (const k of keys) {
        const st = fingerStyle(k);
        const b = h('button', `fl-chip fl-${st.shape}`);
        b.type = 'button';
        b.dataset.key = String(k);
        b.style.setProperty('--c', st.color);
        b.setAttribute('aria-label', `${st.label} ${st.name}`);
        if (st.emoji) b.append(h('span', 'fl-emoji', st.emoji));
        b.append(h('span', 'fl-badge', st.label), h('span', 'fl-name', st.name));
        b.addEventListener('click', () => onExplain?.(k));
        row.append(b);
        chips.set(String(k), b);
      }
      root.append(row); rowEls.push(row);
    }
  };
  let used = active, current = null, playing = null, withLeft = left;
  const paint = () => {
    const st = legendState([...chips.keys()], { current, used, playing });
    for (const [k, b] of chips) {
      const { level, play } = st.get(k);
      b.classList.toggle('on', level === 'cur');
      b.classList.toggle('used', level === 'used');
      b.classList.toggle('dim', level === 'dim');
      b.classList.toggle('play', play);
    }
  };
  build(withLeft); paint();
  el.append(root);
  return {
    el: root,
    /** current — палец(ы) текущего шага (ярко); used — необязательно, пальцы упражнения (обычные). */
    setActive(current_, used_) { current = current_; if (used_ !== undefined) used = used_; paint(); },
    setPlaying(key) { playing = key == null ? null : String(key); paint(); },
    showLeft(on) { if (!!on === withLeft) return; withLeft = !!on; build(withLeft); paint(); },
    destroy() { root.remove(); },
  };
}
