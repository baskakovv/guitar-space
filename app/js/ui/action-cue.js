// Знак «что делать»: ребёнок сразу видит, хлопать сейчас, стучать, петь или играть на гитаре. Сначала крупно, потом табличкой «значок + слово» вверху.
import { h } from './screens.js';

export const CUES = { listen: ['👂', 'Слушаем'], clap: ['👏', 'Хлопаем'], tap: ['👆', 'Стучим по экрану'], sing: ['🎤', 'Поём'], guitar: ['🎸', 'Играем на гитаре'] };
export const BIG_MS = 2000;
const GUITAR = new Set(['play', 'song', 'melt', 'meteors', 'chord', 'checkStrings', 'record', 'tune']);

/** Чем ребёнок отвечает в этом шаге; null — гитара и ладоши не нужны или шаг показывает способ сам (rhythm). */
export function cueOf(step) {
  if (step.type === 'song' && (step.listenOnly || (step.perform && !step.concert))) return 'listen'; // сначала «Смотри»
  if (GUITAR.has(step.type)) return 'guitar';
  if (step.type === 'echo') return 'listen'; // первым играет Аккордий, дальше знак меняет сам шаг
  if (step.type === 'pulse') return step.action === 'clap' || step.action === 'tap' ? step.action : null;
  return step.type === 'sing' ? 'sing' : null;
}

/** host — где встаёт крупный знак, slot — место маленького в верхнем ряду; later(ms, fn) — таймер шага. */
export function createCue({ host, slot, lines, say, later }) {
  let kind = null, big = null, turn = 0;
  const small = h('button', { class: 'cue-small', 'aria-label': 'Что делать', hidden: true, onclick: () => { if (!kind) return; enlarge(); say(lines[kind]); } });
  slot.append(small);
  const shrink = () => { big?.remove(); big = null; };
  function enlarge() {
    shrink();
    big = h('div', { class: 'cue-big', 'aria-hidden': 'true' }, h('div', { class: 'cue-ico' }, CUES[kind][0]), h('div', { class: 'cue-word' }, CUES[kind][1]));
    host.append(big);
    const my = ++turn; later(BIG_MS, () => { if (my === turn) shrink(); });
  }
  return {
    show(k, { big: large = true } = {}) {
      if (k && k === kind) return; // тот же способ — крупно не повторяем
      kind = k && CUES[k] ? k : null; small.hidden = !kind; turn++;
      if (!kind) { shrink(); return; }
      small.replaceChildren(h('span', { class: 'cue-small-ico' }, CUES[kind][0]), h('span', { class: 'cue-small-word' }, CUES[kind][1])); // значок и слово: понятно без крупного знака
      if (large) enlarge(); else shrink();
    },
  };
}
