// Горячие клавиши и педаль (педали-листалки шлют PageDown/PageUp или стрелки): репетиция идёт с гитарой в руках.
// Привязка по event.code, поэтому работает на любой раскладке. Шаги регистрируют кнопки (ui.hotkeys.bind({...})), клавиша
// вызывает ТОТ ЖЕ обработчик, что и кнопка (el.click()), и уважает её disabled/hidden: нажать нечего — клавиша молчит.
// Escape ничего не делает, кроме закрытия карточки объяснения и окон приложения: урок нечаянно не закрыть.
// Значение привязки: кнопка | функция (вернёт false: «не моё», пробуем слой ниже) | {el, run} (кнопка с проверкой перед нажатием).
import { h } from './screens.js';
import { isExplainOpen } from './explain.js';

export const KEYMAP = {
  Space: 'main', PageDown: 'main', KeyR: 'again', PageUp: 'again', Enter: 'next', KeyD: 'demo',
  ArrowLeft: 'slower', ArrowRight: 'faster', KeyL: 'loop', KeyW: 'wait', KeyS: 'mode', KeyM: 'metro',
  Slash: 'help', KeyH: 'help',
};
/** Подписи клавиш на кнопках. */
export const CAPS = { main: 'Пробел', again: 'R', next: 'Enter', demo: 'D', slower: '←', faster: '→', loop: 'L', wait: 'W', mode: 'S', metro: 'M' };
/** Порядок важности: одна подпись на кнопку, побеждает самое важное действие. */
const PRIORITY = ['main', 'next', 'again', 'demo', 'slower', 'faster', 'loop', 'wait', 'mode', 'metro'];
/** Список для окна «Клавиши». */
export const HELP_ROWS = [
  ['Пробел / PageDown', 'Играть, Стоп, Дальше; в ритм-играх Пробел — стук'],
  ['R / PageUp', 'Ещё раз'],
  ['Enter', 'Дальше, Понятно'],
  ['← →', 'Медленнее, Быстрее'],
  ['L  W  S  M', 'Кусочек, Жду, Вместе/Сам, Метроном'],
  ['D', 'Покажи ещё'],
  ['H (или ?)', 'Это окно'],
  ['Esc', 'Закрыть окно'],
];
const TOGGLES = new Set(['loop', 'wait', 'mode']);
const DEBOUNCE_MS = 250;
const SOFT = 'Сначала ■ Стоп';

export const actionFor = (code) => KEYMAP[code] ?? null;

/** Фокус в поле ввода: клавиши не трогаем. Ползунок темпа — не поле: мышь оставляет на нём фокус, а Пробел и педаль должны работать. */
export function isTextTarget(t) {
  const tag = String(t?.tagName ?? t?.tag ?? '').toUpperCase();
  return (tag === 'INPUT' && t.type !== 'range') || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(t?.isContentEditable);
}
/** Подсказки-клавиши показываем, только если похоже на клавиатуру: после первой настоящей клавиши или при мыши (hover + точный указатель). */
export const hintVisible = ({ sawKey = false, hoverFine = false } = {}) => Boolean(sawKey || hoverFine);
/** Настоящая физическая клавиша: не экранная клавиатура/IME. */
export const isRealKey = (e) => e.key !== 'Unidentified' && !e.isComposing && e.keyCode !== 229 && !isTextTarget(e.target);

const parentOf = (e) => e.parentElement ?? e.parent ?? null;
/** Кнопка годится для нажатия: не disabled и не спрятана (ни сама, ни родитель). */
export function isLive(el) {
  for (let e = el; e; e = parentOf(e)) if (e.hidden) return false;
  return !el.disabled;
}
const elOf = (v) => (v && typeof v === 'object' ? ('el' in v ? v.el : v) : null);

/** Чужой интерактивный элемент в фокусе: Enter/Space на нём делают своё. */
function foreignTarget(t, isBound) {
  if (!t) return false;
  let el = null;
  if (typeof t.closest === 'function') el = t.closest('button, a, [tabindex], [role="button"]');
  else if (['BUTTON', 'A'].includes(String(t.tagName ?? '').toUpperCase()) || t.tabIndex >= 0 || t.role === 'button') el = t;
  if (!el || ['BODY', 'HTML'].includes(String(el.tagName ?? '').toUpperCase())) return false;
  return !isBound(el);
}

/**
 * createHotkeys({doc, win, now, isExplainOpen}) → {install, bind, resolve, refresh, onEscape, toggleHelp, helpOpen, keyboardSeen, destroy}.
 * bind(actions) кладёт слой привязок; верхний слой главнее; возвращает unbind.
 */
export function createHotkeys({ doc = globalThis.document, win = globalThis.window, now = () => Date.now(), isExplainOpen: explainOpen = () => false } = {}) {
  const layers = [];
  const escapes = [];
  const handled = new Set();
  const lastAt = new Map();
  const known = new Set(); // кнопки с подписью
  let sawKey = false, hoverFine = false, help = null, installed = false, mql = null, observer = null, raf = 0, flashEl = null, flashT = 0;

  const paintHints = () => doc?.body?.classList?.toggle('kbd', hintVisible({ sawKey, hoverFine }));

  // ---------- подписи: считаем лениво (по нажатию клавиши и по изменению hidden/disabled) ----------
  function topLive(name) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const v = layers[i][name];
      const el = elOf(v);
      if (el && el.dataset && isLive(el)) return el;
    }
    return null;
  }
  function refresh() {
    for (const el of known) if (el.dataset) delete el.dataset.hk;
    known.clear();
    for (const name of PRIORITY) {
      if (!layers.some((l) => l[name])) continue;
      const el = topLive(name);
      if (el && !known.has(el)) { el.dataset.hk = CAPS[name]; known.add(el); }
    }
  }
  const schedule = () => {
    if (raf) return;
    const run = () => { raf = 0; refresh(); };
    raf = typeof win?.requestAnimationFrame === 'function' ? win.requestAnimationFrame(run) : (run(), 0);
  };

  function bind(actions) {
    const layer = { ...actions };
    layers.push(layer);
    refresh();
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
      refresh();
    };
  }
  /** Что выполнит клавиша-действие name сейчас: {run} или null. */
  function resolve(name) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const v = layers[i][name];
      if (!v) continue;
      if (typeof v === 'function') return { run: v };
      if (!isLive(elOf(v))) continue;
      return { run: () => (v.run ? v.run() : v.click()) };
    }
    return null;
  }
  function onEscape(fn) { escapes.push(fn); return () => { const i = escapes.indexOf(fn); if (i >= 0) escapes.splice(i, 1); }; }

  // ---------- короткая подсказка у выключенной кнопки ----------
  function flash(el) {
    try {
      flashEl?.remove?.(); clearTimeout(flashT);
      const r = el.getBoundingClientRect?.();
      const tip = h('div', { class: 'hk-flash', role: 'status' }, SOFT);
      if (r) { tip.style.left = `${Math.round(r.left + r.width / 2)}px`; tip.style.top = `${Math.round(r.top - 8)}px`; }
      doc.body.append(tip); flashEl = tip;
      flashT = setTimeout(() => { tip.remove?.(); if (flashEl === tip) flashEl = null; }, 1500);
    } catch { /* ignore */ }
  }

  // ---------- окно «Клавиши» ----------
  let helpFrom = null;
  function closeHelp() {
    if (!help) return;
    help._off?.(); help.remove?.(); help = null;
    try { helpFrom?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
    helpFrom = null;
  }
  function toggleHelp() {
    if (help) { closeHelp(); return; }
    helpFrom = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
    const off = onEscape(() => closeHelp());
    const ok = h('button', { class: 'btn btn-teal hk-ok', onclick: () => closeHelp() }, 'Понятно ✓');
    help = h('div', { class: 'hk-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Клавиши' },
      h('div', { class: 'hk-card' },
        h('div', { class: 'hk-title' }, '⌨ Клавиши и педаль'),
        h('div', { class: 'hk-list' }, HELP_ROWS.map(([k, t]) => h('div', { class: 'hk-row' }, h('span', { class: 'hk-key' }, k), h('span', { class: 'hk-act' }, t)))),
        h('div', { class: 'hk-note' }, 'Педаль: PageDown — вперёд, PageUp — ещё раз.'),
        ok));
    help._off = off;
    doc.body.append(help);
    try { ok.focus?.({ preventScroll: true }); } catch { /* ignore */ }
  }
  const helpOpen = () => Boolean(help);

  const isBound = (el) => layers.some((l) => Object.values(l).some((v) => v === el || (v && v.el === el)));

  function onKeydown(e) {
    if (e.defaultPrevented) return; // кто-то уже обработал (карточка объяснения, поле, чужая кнопка)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTextTarget(e.target)) return;
    if (isRealKey(e) && !sawKey) { sawKey = true; paintHints(); }
    refresh();
    if (explainOpen()) return; // карточка объяснения сама ловит Enter и Escape
    if (e.code === 'Escape') { const fn = escapes[escapes.length - 1]; if (fn) { fn(); e.preventDefault?.(); } return; }
    const name = actionFor(e.code);
    if (!name) return;
    if (name === 'help') { e.preventDefault?.(); toggleHelp(); return; }
    if (help) return;
    if ((e.code === 'Enter' || e.code === 'Space') && foreignTarget(e.target, isBound)) return;
    if (e.repeat) { if (handled.has(e.code)) e.preventDefault?.(); return; } // удержание клавиши: не дёргаем кнопку снова
    // Пробел-стук в ритм-играх (планшет с клавиатурой: по экрану стучать неудобно): слой tap главнее «main»,
    // без защиты от дребезга (восьмые в быстром темпе чаще 250 мс), время — самого нажатия. Вернул false — «не моё».
    if (e.code === 'Space') {
      for (let i = layers.length - 1; i >= 0; i--) {
        const f = layers[i].tap;
        if (typeof f !== 'function' || f(e.timeStamp > 0 ? e.timeStamp : performance.now()) === false) continue;
        e.preventDefault?.(); handled.add(e.code);
        return;
      }
    }
    for (let i = layers.length - 1; i >= 0; i--) {
      const v = layers[i][name];
      if (!v) continue;
      const el = elOf(v);
      if (el && !isLive(el)) {
        // нажали L/W/S, пока идёт прогон: кнопка видна, но выключена — объясняем, почему молчит
        if (TOGGLES.has(name) && el.disabled && !el.hidden && !parentChainHidden(el)) { flash(el); e.preventDefault?.(); return; }
        continue;
      }
      if (name === 'main' || name === 'next') { // дребезг педали и «долбёжка» Enter: один шаг за 250 мс, лишнее глотаем
        const t = now(), last = lastAt.get(e.code);
        if (last !== undefined && t - last < DEBOUNCE_MS) { e.preventDefault?.(); handled.add(e.code); return; }
      }
      const r = typeof v === 'function' ? v() : v.run ? v.run() : v.click();
      if (r === false) continue;
      if (name === 'main' || name === 'next') lastAt.set(e.code, now());
      e.preventDefault?.();
      handled.add(e.code);
      return;
    }
  }
  function parentChainHidden(el) { for (let p = parentOf(el); p; p = parentOf(p)) if (p.hidden) return true; return false; }
  function onKeyup(e) {
    if (handled.delete(e.code)) e.preventDefault?.(); // Space активировал бы сфокусированную кнопку второй раз
  }
  // после нажатия мышью/пальцем фокус с кнопки снимаем: иначе Space повторил бы её
  function onClick(e) {
    const b = e.target?.closest?.('button, [tabindex]') ?? (String(e.target?.tagName ?? '').toUpperCase() === 'BUTTON' ? e.target : null);
    if (e.detail > 0 && b) setTimeout(() => b.blur?.(), 0);
  }

  function install() {
    if (installed || typeof doc?.addEventListener !== 'function') return;
    installed = true;
    doc.addEventListener('keydown', onKeydown);
    doc.addEventListener('keyup', onKeyup);
    doc.addEventListener('click', onClick, true);
    try {
      mql = win?.matchMedia?.('(any-pointer: fine) and (hover: hover)') ?? null;
      hoverFine = Boolean(mql?.matches);
      mql?.addEventListener?.('change', (ev) => { hoverFine = Boolean(ev.matches); paintHints(); });
    } catch { /* ignore */ }
    try {
      if (typeof win?.MutationObserver === 'function' || typeof globalThis.MutationObserver === 'function') {
        const MO = win?.MutationObserver ?? globalThis.MutationObserver;
        observer = new MO(() => schedule());
        observer.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled'] });
      }
    } catch { /* ignore */ }
    paintHints();
  }
  function destroy() {
    doc?.removeEventListener?.('keydown', onKeydown); doc?.removeEventListener?.('keyup', onKeyup); doc?.removeEventListener?.('click', onClick, true);
    observer?.disconnect?.(); observer = null;
    installed = false; closeHelp(); layers.length = 0; escapes.length = 0; refresh();
  }
  return { install, bind, resolve, refresh, onEscape, toggleHelp, helpOpen, keyboardSeen: () => sawKey, destroy };
}

/** Общий экземпляр приложения; слушатели вешает main.js (hotkeys.install()), не побочный эффект импорта. */
export const hotkeys = createHotkeys({ isExplainOpen });
