// Поезд ритма: один вагон — одна доля. Нота сидит в своём вагоне, долгая тянется в соседние, пауза — пустой вагон.
import { h } from './screens.js';
import { wagons } from '../core/rhythm.js';

const BARS_IN_ROW = 2;
const KIND = new Map([[0.5, 'eighth'], [1, 'quarter'], [1.5, 'dotted'], [2, 'half'], [3, 'half3'], [4, 'whole']]);

function part(p, total) {
  const kind = p.rest ? 'rest' : KIND.get(total) ?? 'quarter', tail = p.from !== undefined;
  const glyph = p.rest ? h('div', { class: 'rt-rest' }, 'ш') : tail ? h('div', { class: 'rt-line' })
    : h('div', { class: 'rt-note' }, h('i', { class: 'rt-stem' }), h('i', { class: 'rt-flag' }), h('i', { class: 'rt-head' }), h('i', { class: 'rt-dot' }));
  return h('div', { class: `rt-part k-${kind}${tail ? ' tail' : ''}${p.dur < 1 ? ' short' : ''}` }, glyph,
    h('div', { class: 'rt-syl' }, p.rest ? (p.dur < 1 ? '' : 'тихо') : tail ? 'а' : kind === 'eighth' ? 'ти' : 'та'), h('div', { class: 'rt-badge' }));
}

/** createTrain(parseRhythm(…)) → {el, at(beat), mark(idx, 'hit'|'early'|'late'|'miss'), extra(beat), reset(), destroy()}; idx — номер среди звучащих нот. */
export function createTrain(parsed) {
  const sounding = parsed.notes.filter((n) => !n.rest);
  const parts = [], byNote = new Map(); // parts: {el, from, to}; byNote: номер ноты → её вагон с головкой
  const bars = [], wagonEls = []; // wagonEls[i] — вагон доли i
  wagons(parsed).forEach((w, i) => {
    let beat = i;
    const els = w.parts.map((p) => {
      const el = part(p, p.rest ? 1 : sounding[p.note].dur);
      parts.push({ el, from: beat, to: beat + p.dur }); beat += p.dur;
      if (!p.rest && p.from === undefined) byNote.set(p.note, el);
      return el;
    });
    const beam = els.length === 2 && w.parts.every((p) => !p.rest && p.from === undefined && sounding[p.note].dur === 0.5);
    const wagon = h('div', { class: `rt-wagon${w.beat === 0 ? ' strong' : ''}` }, h('div', { class: `rt-box${beam ? ' beam' : ''}` }, ...els), h('div', { class: 'rt-num' }, String(w.beat + 1)));
    (bars[w.bar] ??= []).push(wagon); wagonEls.push(wagon);
  });
  const rows = [];
  for (let b = 0; b < bars.length; b += BARS_IN_ROW) {
    rows.push(h('div', { class: 'rt-row' }, h('div', { class: `rt-loco${b ? ' more' : ''}`, 'aria-hidden': 'true' }, h('i', { class: 'rt-chimney' }), h('i', { class: 'rt-cab' }), h('i', { class: 'rt-lamp' })),
      ...bars.slice(b, b + BARS_IN_ROW).map((ws) => h('div', { class: 'rt-bar' }, ...ws))));
  }
  const el = h('div', { class: 'rt-train', 'data-bars': String(parsed.bars) }, ...rows);
  el.style.setProperty('--rt-beats', String(Math.min(parsed.bars, BARS_IN_ROW) * parsed.meter));
  const reset = () => { for (const p of parts) { p.el.dataset.state = ''; p.el.classList.remove('on'); } for (const w of wagonEls) delete w.dataset.extra; };
  reset();
  return {
    el,
    /** Где сейчас поезд: светится вагон этой доли; мимо поезда — не светится ничего. */
    at(beat) { for (const p of parts) p.el.classList.toggle('on', beat >= p.from - 1e-6 && beat < p.to - 1e-6); },
    mark(idx, state) { const p = byNote.get(idx); if (p) p.dataset.state = state; },
    /** Лишний удар на доле beat: красный крестик на вагоне этой доли (до reset). */
    extra(beat) { const w = wagonEls[Math.floor(beat + 1e-6)]; if (w) w.dataset.extra = '1'; },
    reset,
    destroy() { el.remove(); },
  };
}
