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
  const off = app.mic.on(type, (ev) => { if (ui.alive() && !app.explainPaused) fn(ev); }); // пока открыто объяснение, ничего не засчитываем
  ui.onCancel(off);
  return off;
}

/** Не ловим собственный голос Аккордия как «игру» (в dev с клавишами 1–6 это не нужно). */
export const voiceTalking = (app) => !app.dev && Boolean(app.akkordiy?.talking);

/**
 * Глушит микрофон на `ms` (звук приложения: демо, образец, щелчки). Один общий таймер на всё приложение: новый вызов
 * продлевает глушение, а уход из шага НЕ размыкает раньше времени, поэтому хвост звука не попадёт в микрофон следующего шага.
 */
export function muteFor(app, ms) {
  const st = (app.muteState ??= { until: 0, timer: 0 });
  const until = performance.now() + ms;
  app.mic.mute?.();
  if (until <= st.until) return;
  st.until = until;
  clearTimeout(st.timer);
  st.timer = setTimeout(() => { st.until = 0; app.mic.unmute?.(); }, ms);
}

/** Объяснение открыто: микрофон глух, пока карточка на экране (никакие таймеры его не размыкают). */
export function holdMute(app) {
  const st = (app.muteState ??= { until: 0, timer: 0 });
  clearTimeout(st.timer);
  if (Number.isFinite(st.until)) st.held = st.until; // глушение звука приложения (образец, щелчки), которое ещё не кончилось
  st.until = Infinity;
  app.mic.mute?.();
}
/** Карточку закрыли: микрофон размыкается после хвоста голоса. */
export function releaseMute(app, tailMs = 900) {
  const st = (app.muteState ??= { until: 0, timer: 0 });
  const now = performance.now();
  const until = Math.max(st.held ?? 0, now + tailMs); // не раньше, чем кончится звук, начатый до объяснения
  st.held = 0;
  st.until = 0;
  muteFor(app, until - now);
}

/** Поправка на задержку микрофона (папина настройка): время события минус latencyMs. */
export const micTime = (app, ev) => (ev.tMs ?? performance.now()) - (app.progress?.get().settings.latencyMs ?? 0);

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
