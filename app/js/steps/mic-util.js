// Общие помощники шагов с микрофоном.
import { matchOpenString } from '../core/match.js';
import { h } from '../ui/screens.js';

/** Номер открытой струны по событию onset ({freq|null}) или null. */
export function stringFromOnset(ev) {
  if (!ev || !(ev.freq > 0)) return null;
  return matchOpenString(ev.freq)?.string ?? null;
}

/** В dev фальшивый микрофон «включается» сам; настоящий стартует только по жесту ребёнка на первом экране. */
export function ensureMic(app) {
  if (app.dev && app.mic.state === 'off') Promise.resolve(app.mic.start?.()).catch(() => {});
}
export const micOk = (app) => app.mic.state === 'ok' || (app.dev && app.mic.state === 'off');

/** Подписка на события микрофона с автоотпиской при отмене шага. */
export function listen(app, ui, type, fn) {
  const off = app.mic.on(type, (ev) => { if (ui.alive()) fn(ev); });
  ui.onCancel(off);
  return off;
}

/** Не ловим собственный голос Аккордия как «игру» (в dev с клавишами 1–6 это не нужно). */
export const voiceTalking = (app) => !app.dev && Boolean(app.akkordiy?.talking);

export function mutedDuring(app, ui) {
  ui.onCancel(() => app.mic.unmute?.());
  return {
    on() { app.mic.mute?.(); },
    off() { if (ui.alive()) app.mic.unmute?.(); },
  };
}

/** Кнопка «Получилось ✓» и подпись про микрофон. Возвращает {el, show(), hide(), note(on)}. */
export function createManual({ label = 'Получилось ✓', onClick }) {
  const btn = h('button', { class: 'btn btn-gold pl-done', hidden: true, onclick: onClick }, label);
  const cap = h('div', { class: 'pl-micoff', hidden: true }, 'Микрофон выключен — нажми, когда сыграешь');
  const el = h('div', { class: 'pl-manual' }, cap, btn);
  return {
    el,
    show() { btn.hidden = false; },
    hide() { btn.hidden = true; cap.hidden = true; },
    note(on) { cap.hidden = !on; },
  };
}
