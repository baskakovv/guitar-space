// Общие помощники шагов с микрофоном.
import { matchOpenString } from '../core/match.js';
import { OPEN_STRINGS } from '../core/notes.js';
import { h } from '../ui/screens.js';

/** Номер открытой струны по событию onset ({freq|null}) или null. */
export function stringFromOnset(ev) {
  if (!ev || !(ev.freq > 0)) return null;
  const direct = matchOpenString(ev.freq)?.string;
  if (direct) return direct;
  // микрофон планшета часто слышит толстую струну на октаву выше (обертон сильнее основного тона). Октава вверх или вниз
  // у открытой струны ни с какой другой открытой не совпадает (совпадает только через две октавы: шестая и первая — ми)
  return matchOpenString(ev.freq / 2)?.string ?? matchOpenString(ev.freq * 2)?.string ?? null;
}

/** Номера открытых струн → midi для подсказки уху (пустые пропускаем; нечего ждать — null). */
export function openMidis(strings) {
  const out = strings.map((n) => OPEN_STRINGS[n - 1]?.midi).filter((m) => m > 0);
  return out.length ? out : null;
}

/** В dev фальшивый микрофон «включается» сам; настоящий стартует только по жесту ребёнка на первом экране. */
export function ensureMic(app) {
  if (app.dev && app.mic.state === 'off') Promise.resolve(app.mic.start?.()).catch(() => {});
}
export const micOk = (app) => app.mic.state === 'ok' || (app.dev && app.mic.state === 'off');

/**
 * Подписка на события микрофона с автоотпиской при отмене шага. Пока шаг слушает, фильтр эха не учится
 * (mic.listening): ребёнок играет на долю вместе со звуком приложения — на гитаре фильтр учиться не должен.
 * expect() → [midi] | null — какие ноты шаг ждёт сейчас: уху легче узнать тихую или задетую вместе с соседней струну.
 */
export function listen(app, ui, type, fn, expect = null) {
  const offSub = app.mic.on(type, (ev) => { if (ui.alive() && !app.explainPaused) fn(ev); }); // пока открыто объяснение, ничего не засчитываем
  const release = holdListening(app), unexpect = expect ? app.mic.expect?.(expect) : null;
  let done = false;
  const off = () => { if (done) return; done = true; offSub(); unexpect?.(); release(); };
  ui.onCancel(off);
  return off;
}

/** Счётчик слушающих подписок приложения: фильтр эха замирает с первой и оживает после последней. */
export function holdListening(app) {
  const st = (app.listenHolds ??= { n: 0 });
  if (st.n++ === 0) app.mic.listening?.(true);
  let done = false;
  return () => { if (done) return; done = true; st.n = Math.max(0, st.n - 1); if (st.n === 0) app.mic.listening?.(false); };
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

/**
 * Сокращает текущее глушение до `tailMs` (прогон «Послушать» оборван или закончен: оркестр уже молчит, ждать остаток не нужно).
 * Никогда не удлиняет глушение и не снимает удержание объяснения (holdMute).
 */
export function shortenMute(app, tailMs = 1000) {
  const st = app.muteState;
  if (!st) return;
  const until = performance.now() + tailMs;
  // карточка объяснения открыта: удержание не снимаем, но звук, начатый до неё, уже оборван — после закрытия не ждём его остаток
  if (st.until === Infinity) { if (st.held > until) st.held = until; return; }
  if (!(st.until > until)) return;
  st.until = until;
  clearTimeout(st.timer);
  st.timer = setTimeout(() => { st.until = 0; app.mic.unmute?.(); }, tailMs);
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
export function createManual({ label = 'Получилось ✓', onClick, app = null, ui = null }) {
  const btn = h('button', { class: 'btn btn-gold pl-done', hidden: true, onclick: onClick }, label);
  const cap = h('div', { class: 'pl-micoff', hidden: true }, 'Микрофон выключен — нажми, когда сыграешь');
  const el = h('div', { class: 'pl-manual' }, cap, btn);
  // микрофон включили посреди шага: на первом же звуке «Получилось ✓» уходит (события состояния у микрофона нет)
  if (app?.mic?.on && ui?.onCancel) ui.onCancel(app.mic.on('onset', () => { if (micOk(app)) { btn.hidden = true; cap.hidden = true; } }));
  return {
    el,
    show() { if (app && micOk(app)) return; btn.hidden = false; },
    hide() { btn.hidden = true; cap.hidden = true; },
    note(on) { cap.hidden = !on; },
  };
}
