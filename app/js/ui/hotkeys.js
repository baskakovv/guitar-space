// Горячие клавиши и педаль (педали-листалки шлют PageDown/PageUp или стрелки): репетиция идёт с гитарой в руках.
// Привязка по event.code, поэтому работает на любой раскладке. Шаги регистрируют кнопки (ui.hotkeys.bind({...})), клавиша
// вызывает ТОТ ЖЕ обработчик, что и кнопка (el.click()), и уважает её disabled/hidden: нажать нечего — клавиша молчит.
// Escape ничего не делает, кроме закрытия карточки объяснения и окон приложения: урок нечаянно не закрыть.
import { h } from './screens.js';

export const KEYMAP = {
  Space: 'main', PageDown: 'main', KeyR: 'again', PageUp: 'again', Enter: 'next',
  ArrowLeft: 'slower', ArrowRight: 'faster', KeyL: 'loop', KeyW: 'wait', KeyS: 'mode', KeyM: 'metro',
  Slash: 'help', KeyH: 'help',
};
/** Подписи клавиш на кнопках. */
export const CAPS = { main: 'Пробел', again: 'R', next: 'Enter', slower: '←', faster: '→', loop: 'L', wait: 'W', mode: 'S', metro: 'M' };
/** Список для окна «Клавиши». */
export const HELP_ROWS = [
  ['Пробел или PageDown', 'Играть / Стоп'],
  ['R или PageUp', 'Ещё раз'],
  ['Enter', 'Дальше / Понятно'],
  ['← →', 'Медленнее / Быстрее'],
  ['L', 'Кусочек'],
  ['W', 'Жду тебя'],
  ['S', 'Вместе / Сам'],
  ['M', 'Метроном'],
  ['? или H', 'Это окно'],
  ['Esc', 'Закрыть окно (из урока не выходит)'],
];

export const actionFor = (code) => KEYMAP[code] ?? null;

/** Фокус в поле ввода: клавиши не трогаем. */
export function isTextTarget(t) {
  const tag = String(t?.tagName ?? t?.tag ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(t?.isContentEditable);
}
/** Подсказки-клавиши показываем, только если похоже на клавиатуру: после первого нажатия клавиши или при мыши (hover + точный указатель). */
export const hintVisible = ({ sawKey = false, hoverFine = false } = {}) => Boolean(sawKey || hoverFine);

const parentOf = (e) => e.parentElement ?? e.parent ?? null;
/** Кнопка годится для нажатия: не disabled и не спрятана (ни сама, ни родитель). */
export function isLive(el) {
  for (let e = el; e; e = parentOf(e)) if (e.hidden) return false;
  return !el.disabled;
}

/**
 * createHotkeys({doc, win, isExplainOpen}) → {install, bind, onEscape, toggleHelp, helpOpen, resolve, keyboardSeen, destroy}.
 * bind(actions) кладёт слой: {main, again, next, slower, faster, loop, wait, mode, metro}, значение — кнопка или функция
 * (функция может вернуть false: «не моё», тогда пробуем нижний слой). Верхний слой главнее. Возвращает unbind.
 */
export function createHotkeys({ doc = globalThis.document, win = globalThis.window, isExplainOpen = () => false } = {}) {
  const layers = [];
  const escapes = [];
  const handled = new Set();
  let sawKey = false, help = null, installed = false;

  const hoverFine = () => { try { return Boolean(win?.matchMedia?.('(hover: hover) and (pointer: fine)').matches); } catch { return false; } };
  const paintHints = () => doc?.body?.classList?.toggle('kbd', hintVisible({ sawKey, hoverFine: hoverFine() }));

  // подпись клавиши получает только кнопка, которая сейчас «главная» для действия (верхний слой), иначе на двух кнопках была бы одна буква
  const known = new Set();
  function paintCaps() {
    for (const el of known) { if (el.dataset) delete el.dataset.hk; }
    const names = new Set(layers.flatMap((l) => Object.keys(l)));
    for (const name of names) {
      for (let i = layers.length - 1; i >= 0; i--) {
        const v = layers[i][name];
        if (v && typeof v !== 'function' && v.dataset) {
          v.dataset.hk = CAPS[name]; known.add(v);
          try { if (win?.getComputedStyle?.(v).position === 'static') v.style.position = 'relative'; } catch { /* ignore */ }
          break;
        }
      }
    }
  }
  function bind(actions) {
    const layer = { ...actions };
    layers.push(layer);
    paintCaps();
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
      paintCaps();
    };
  }
  /** Что выполнит клавиша-действие name сейчас: {run} или null. */
  function resolve(name) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const v = layers[i][name];
      if (!v) continue;
      if (typeof v === 'function') return { run: v };
      if (isLive(v)) return { run: () => v.click() };
    }
    return null;
  }
  function onEscape(fn) { escapes.push(fn); return () => { const i = escapes.indexOf(fn); if (i >= 0) escapes.splice(i, 1); }; }

  function closeHelp() { if (!help) return; help._off?.(); help.remove?.(); help = null; }
  function toggleHelp() {
    if (help) { closeHelp(); return; }
    const off = onEscape(() => closeHelp());
    const ok = h('button', { class: 'btn btn-teal hk-ok', onclick: () => closeHelp() }, 'Понятно ✓');
    help = h('div', { class: 'hk-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Клавиши' },
      h('div', { class: 'hk-card' },
        h('div', { class: 'hk-title' }, '⌨ Клавиши и педаль'),
        h('div', { class: 'hk-list' }, HELP_ROWS.map(([k, t]) => h('div', { class: 'hk-row' }, h('span', { class: 'hk-key' }, k), h('span', { class: 'hk-act' }, t)))),
        h('div', { class: 'hk-note' }, 'Педаль-листалка шлёт PageDown и PageUp: это «Играть» и «Ещё раз».'),
        ok));
    help._off = off;
    doc.body.append(help);
    ok.focus?.();
  }
  const helpOpen = () => Boolean(help);

  function focusedForeign(t) {
    // Enter/Space на сфокусированной чужой кнопке (например «Домой») делают своё, а не наше действие
    const tag = String(t?.tagName ?? t?.tag ?? '').toUpperCase();
    if (tag !== 'BUTTON' && tag !== 'A') return false;
    return !layers.some((l) => Object.values(l).includes(t));
  }

  function onKeydown(e) {
    sawKey = true; paintHints();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTextTarget(e.target)) return;
    if (isExplainOpen()) return; // карточка объяснения сама ловит Enter и Escape
    if (e.code === 'Escape') { const fn = escapes[escapes.length - 1]; if (fn) { fn(); e.preventDefault?.(); } return; }
    const name = actionFor(e.code);
    if (!name) return;
    if (name === 'help') { e.preventDefault?.(); toggleHelp(); return; }
    if (help) return;
    if ((e.code === 'Enter' || e.code === 'Space') && focusedForeign(e.target)) return;
    if (e.repeat) { if (handled.has(e.code)) e.preventDefault?.(); return; } // удержание клавиши: не дёргаем кнопку снова
    for (let i = layers.length - 1; i >= 0; i--) {
      const v = layers[i][name];
      if (!v) continue;
      if (typeof v === 'function') { if (v() === false) continue; } else if (isLive(v)) v.click(); else continue;
      e.preventDefault?.();
      handled.add(e.code);
      return;
    }
  }
  function onKeyup(e) {
    if (handled.delete(e.code)) e.preventDefault?.(); // Space активировал бы сфокусированную кнопку второй раз
  }
  // после нажатия мышью/пальцем фокус с кнопки снимаем: иначе Space повторил бы её
  function onClick(e) {
    const t = e.target;
    if (e.detail > 0 && String(t?.tagName ?? '').toUpperCase() === 'BUTTON') setTimeout(() => t.blur?.(), 0);
  }

  function install() {
    if (installed || typeof doc?.addEventListener !== "function") return;
    installed = true;
    doc.addEventListener('keydown', onKeydown);
    doc.addEventListener('keyup', onKeyup);
    doc.addEventListener('click', onClick, true);
    paintHints();
  }
  function destroy() {
    doc?.removeEventListener?.('keydown', onKeydown); doc?.removeEventListener?.('keyup', onKeyup); doc?.removeEventListener?.('click', onClick, true);
    installed = false; closeHelp(); layers.length = 0; escapes.length = 0;
  }
  return { install, bind, resolve, onEscape, toggleHelp, helpOpen, keyboardSeen: () => sawKey, destroy, _keydown: onKeydown, _keyup: onKeyup };
}

import { isExplainOpen } from './explain.js';
/** Общий экземпляр приложения. */
export const hotkeys = createHotkeys({ isExplainOpen });
hotkeys.install(); // слушаем клавиши с момента загрузки; без document (тесты) ничего не делает
