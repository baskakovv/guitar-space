// «Нажми — объясню»: всплывающая карточка с короткой подписью, картинкой и подробным объяснением. Голос читает explain.
// Работает и вне урока (экран «Шпаргалка»). Не бросает: без картинки или голоса просто показывает текст.
import { h } from './screens.js';
import { renderShow } from './show.js';
import { termLine, stepLine } from '../core/terms.js';
import { holdMute, releaseMute } from '../steps/mic-util.js';

let open = null; // {close}

/** Приводит термин словарика, шаг howTo или готовое {short, line, show} к одному виду. */
export function normalizeExplain(item) {
  if (item.line) return { id: item.id, short: item.short, text: item.line.text, line: item.line, show: item.show };
  if (item.icon !== undefined || (item.text && !item.short)) { // шаг карточки howTo: {id, text, explain, icon?}
    return { id: item.id, short: item.text, text: item.explain, line: stepLine(item), show: item.show, icon: item.icon };
  }
  return { id: item.id, short: item.short, text: item.explain, line: termLine(item), show: item.show };
}

/**
 * explain(item, {app}) → Promise, который выполняется, когда карточку закрыли.
 * Голос звучит ВСЕГДА. Пока карточка открыта: микрофон глух (holdMute), шаг стоит на паузе (app.explainHooks.pause/resume,
 * их ставит шаг через ui.onExplain), ничего не засчитывается (app.explainPaused), реплики урока ждут (app.explainHold).
 * Закрывает только «Понятно ✓» или Esc: тап по фону НЕ закрывает (ребёнок читает по слогам). Системная кнопка «Назад»
 * Android не перехватывается (pushState нельзя): она уходит из урока, как и везде.
 */
export function explain(item, { app } = {}) {
  closeExplain();
  const e = normalizeExplain(item);
  const trigger = document.activeElement;
  let shown = null, release = () => {}, done = false;
  const hold = new Promise((r) => { release = r; });
  const picture = h('div', { class: 'xp-pic' });
  const btn = h('button', { class: 'btn btn-teal xp-ok' }, 'Понятно ✓');
  const card = h('div', { class: 'xp-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': e.short },
    h('div', { class: 'xp-title' }, e.icon ? h('span', { class: 'xp-icon' }, e.icon) : null, e.short),
    e.show ? picture : null,
    h('div', { class: 'xp-text' }, e.text),
    btn);
  const back = h('div', { class: 'xp-back' }, card); // фон намеренно не закрывает карточку
  const onKey = (ev) => { if (ev.key === 'Escape' || ev.key === 'Enter') { ev.preventDefault?.(); close(); } };
  function close() {
    if (done) return;
    done = true;
    document.removeEventListener('keydown', onKey);
    shown?.destroy?.();
    back.remove();
    app?.voice?.stop?.();
    if (app) {
      app.explainPaused = false;
      if (app.explainHold === hold) app.explainHold = null;
      releaseMute(app, 900); // хвост голоса не должен попасть в микрофон
      app.explainHooks?.resume?.();
    }
    if (open?.close === close) open = null;
    // фокус возвращаем только настоящей кнопке: на слове-термине Enter снова открыл бы объяснение вместо «Дальше»
    if (String(trigger?.tagName ?? '').toUpperCase() === 'BUTTON') trigger.focus?.();
    release();
  }
  btn.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  open = { close };
  document.body.append(back);
  if (e.show && app) { try { shown = renderShow(picture, e.show, app, { compact: true }); } catch (err) { console.warn(err); } }
  if (app) {
    app.explainPaused = true;
    app.explainHold = hold;
    holdMute(app);
    app.explainHooks?.pause?.();
    app.voice?.stop?.(); // речь Аккордия обрывается на любом пути (тап по слову, шагу, пальцу, словарю)
    if (!app.silent) {
      app.akkordiy?.pose?.('explain');
      Promise.resolve(app.voice?.say?.(e.line)).catch((err) => console.warn('explain voice', err));
    }
  }
  btn.focus?.();
  const done$ = hold;
  return done$;
}

export function closeExplain() { open?.close(); }
export const isExplainOpen = () => open !== null;
