// Карточка-подсказка левой руке в песне: «глухо» (прижми ближе к полоске) и «палец соскочил?».
// Текст крупно и мини-рука с подсвеченным пальцем; Аккордий говорит ту же реплику; через 3 с карточка прячется сама.
import { renderHand } from './visuals/hand.js';
import { fingerStyle } from './visuals/finger-style.js';
import { h } from './screens.js';

export const TIP_MS = 3000;

/**
 * createFretTip(host, {app, ui}) → {show(kind: 'dull'|'slip', {finger}), destroy()}.
 * finger — 1…4 (у «глухо» можно без пальца: рука без подсветки). Не говорит поверх речи Аккордия.
 * quiet — только карточка, без голоса (во время прохода песни: пока Аккордий говорит, шаг не слышит щипков).
 */
export function createFretTip(host, { app, ui }) {
  const L = app.content.common.fingers;
  const textEl = h('div', { class: 'fret-tip-text' });
  const handEl = h('div', { class: 'fret-tip-hand' });
  const card = h('div', { class: 'fret-tip', hidden: true, role: 'status' }, textEl, handEl);
  host.append(card);
  const hand = renderHand(handEl, { hand: 'left', compact: true });
  let shown = 0;

  function show(kind, { finger = null, quiet = false } = {}) {
    const f = finger >= 1 && finger <= 4 ? finger : null;
    const line = kind === 'slip' ? L[`slip${f ?? 1}`] : L.dull;
    if (!line) return;
    const mine = ++shown;
    textEl.textContent = line.text;
    card.dataset.kind = kind; card.dataset.finger = String(f ?? '');
    card.style.setProperty('--tip-color', f ? fingerStyle(f).color : '#ff9f1c');
    hand.setHighlight(f ? String(f) : null);
    card.hidden = false;
    if (!quiet && !(!app.dev && app.akkordiy?.talking)) ui.say(line, 'explain');
    ui.later(TIP_MS, () => { if (shown === mine) card.hidden = true; });
  }
  return { show, destroy() { shown++; hand.destroy(); card.remove(); } };
}
