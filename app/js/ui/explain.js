// «Нажми — объясню»: всплывающая карточка с короткой подписью, картинкой и подробным объяснением. Голос читает explain.
// Работает и вне урока (экран «Шпаргалка»). Не бросает: без картинки или голоса просто показывает текст.
import { h } from './screens.js';
import { renderShow } from './show.js';
import { termLine, stepLine } from '../core/terms.js';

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
 * explain(item, {app, ui?}) → Promise, который выполняется, когда карточку закрыли.
 * Голос: во время микрофонной фазы (app.listening) и в тихом режиме не звучит, текст объяснения остаётся на экране:
 * иначе голос Аккордия попадёт в микрофон и засчитается как игра. Пока карточка открыта, урок ждёт (app.explainHold).
 */
export function explain(item, { app } = {}) {
  closeExplain();
  const e = normalizeExplain(item);
  const voiceOn = !app?.silent && !app?.listening;
  let shown = null, release = () => {}, done = false;
  const hold = new Promise((r) => { release = r; });
  const picture = h('div', { class: 'xp-pic' });
  const btn = h('button', { class: 'btn btn-teal xp-ok', onclick: () => close() }, 'Понятно ✓');
  const card = h('div', { class: 'xp-card', role: 'dialog', 'aria-label': e.short },
    h('div', { class: 'xp-title' }, e.icon ? h('span', { class: 'xp-icon' }, e.icon) : null, e.short),
    e.show ? picture : null,
    h('div', { class: 'xp-text' }, e.text),
    btn);
  const back = h('div', { class: 'xp-back', onclick: (ev) => { if (ev.target === back) close(); } }, card);
  document.body.append(back);
  if (e.show && app) { try { shown = renderShow(picture, e.show, app, { compact: true }); } catch (err) { console.warn(err); } }

  const done$ = new Promise((resolve) => {
    function close() {
      if (done) return;
      done = true;
      shown?.destroy?.();
      back.remove();
      if (voiceOn) app.voice?.stop?.();
      if (app?.explainHold === hold) app.explainHold = null;
      if (open?.close === close) open = null;
      release();
      resolve();
    }
    btn.onclick = close;
    open = { close };
  });
  const close = open.close;
  if (app) app.explainHold = hold;
  if (voiceOn) {
    app.akkordiy?.pose?.('explain');
    // say() сам останавливает предыдущую реплику: тап по термину во время речи Аккордия обрывает её
    Promise.resolve(app.voice?.say?.(e.line)).catch((err) => console.warn('explain voice', err));
  }
  btn.focus?.();
  return done$;
}

export function closeExplain() { open?.close(); }
