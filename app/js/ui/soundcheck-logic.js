// Чистая логика экрана «Проверка звука»: счёт онсетов, заморозка ERLE, ход проверки (runSoundcheck), итоговая фраза для папы.
export const TARGET_NOTES = 5;
export const GOOD_ERLE_DB = 15;
export const BAD_ERLE_DB = 10;
export const LISTEN_SEC = 8;
export const PLAY_SEC = 14;
const MEDIAN_WINDOW_SEC = 2; // ERLE в итог — медиана последних 2 с фазы «слушаю», а не один замер
const E4 = 329.63, E4_MIDI = 64;
const near = (f, ref, c = 50) => f > 0 && Math.abs(1200 * Math.log2(f / ref)) <= c;

/**
 * Итог проверки одной фразой + что делать. kind: great | partly | phones | nomeasure | retry; ok — только great.
 * line — ключ озвучки в common.soundcheck (совпадает с причиной на экране). Слова простые, без «ERLE»: папа читает на планшете.
 * Переключатель наушников показывать при любом итоге, кроме great (см. showPhones).
 */
export function verdictOf({ erleDb, heard, falseEvents }) {
  if (erleDb == null) {
    return {
      kind: 'nomeasure', ok: false, line: 'nomeasure',
      headline: 'Подавление эха не включилось — играйте в наушниках.',
      advice: 'Включите переключатель «Играем в наушниках» ниже. Если наушников нет, проверьте, что микрофон разрешён, и нажмите «Ещё раз».',
    };
  }
  if (erleDb < BAD_ERLE_DB || falseEvents >= 3) {
    return {
      kind: 'phones', ok: false, line: 'bad',
      headline: 'Лучше играть в наушниках: в комнате сильное эхо.',
      advice: 'Включите переключатель «Играем в наушниках» ниже. Или сделайте звук тише и поверните планшет динамиком от гитары.',
    };
  }
  if (heard >= TARGET_NOTES && (erleDb < GOOD_ERLE_DB || falseEvents > 1)) { // «эхо ещё слышно» — только при 5 из 5; меньше нот — «ещё раз»; одна лишняя — случайность
    return {
      kind: 'partly', ok: false, line: 'partly',
      headline: 'Эхо ещё слышно.',
      advice: 'Сделайте звук чуть тише и проверьте ещё раз. Или играйте в наушниках — переключатель ниже.',
    };
  }
  if (heard >= TARGET_NOTES) {
    return { kind: 'great', ok: true, line: 'good', headline: 'Всё отлично — можно играть без наушников.', advice: 'Ничего менять не нужно.' };
  }
  return {
    kind: 'retry', ok: false, line: 'retry',
    headline: `Почти получилось: услышано нот ${heard} из ${TARGET_NOTES}.`,
    advice: 'Сыграйте первую струну погромче, по одному разу, и нажмите «Ещё раз».',
  };
}
export const showPhones = (v) => v.kind !== 'great';

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };

/**
 * Счётчик проверки. Фазы: idle (до начала и пока Аккордий говорит перед «вжухом»), listen (ребёнок молчит, меряем эхо),
 * talk (Аккордий объясняет, что играть: ничего не считаем), play (ребёнок играет первую струну), done.
 * Онсеты во время речи Аккордия не считаются ни в одной фазе; ERLE и задержка меряются только в listen и после неё заморожены.
 */
export function createStatTracker({ isSpeaking }) {
  const stat = { falseEvents: 0, heard: 0, erleDb: null, delayMs: null };
  let phase = 'idle';
  let samples = []; // {t, erleDb, delayMs}
  const t = {
    stat,
    onDone: null,
    get phase() { return phase; },
    setPhase(p) { phase = p; },
    /** a: {erleDb, delayMs}; time — секунды. Итог: медиана за последние MEDIAN_WINDOW_SEC. */
    measure(a, time = 0) {
      if (phase !== 'listen' || !a) return;
      samples.push({ t: time, erleDb: Number.isFinite(a.erleDb) ? a.erleDb : null, delayMs: Number.isFinite(a.delayMs) ? a.delayMs : null });
      const recent = samples.filter((s) => s.t >= time - MEDIAN_WINDOW_SEC);
      stat.erleDb = median(recent.filter((s) => s.erleDb != null).map((s) => s.erleDb));
      stat.delayMs = median(recent.filter((s) => s.delayMs != null).map((s) => s.delayMs));
    },
    onset(e) {
      if (isSpeaking()) return;
      if (phase === 'listen') stat.falseEvents++;
      else if (phase === 'play') {
        if (near(e.freq, E4)) {
          if (stat.heard < TARGET_NOTES) stat.heard++;
          if (stat.heard === TARGET_NOTES) { phase = 'done'; t.onDone?.(); }
        } else if (e.freq) stat.falseEvents++;
      }
    },
    reset() { stat.falseEvents = 0; stat.heard = 0; stat.erleDb = null; stat.delayMs = null; phase = 'idle'; samples = []; },
  };
  return t;
}

/** Состояние фильтра: mic.aecState() или, пока его нет, mic.aec ({converged, erleDb, delayMs}). */
export const readAec = (mic) => mic.aecState?.() ?? mic.aec ?? null;

/**
 * Ход проверки. Всё внешнее — снаружи (для теста и экрана):
 *  mic {on, listening?, aecState?, aec?, start?}, say(key) → Promise (резолв, когда реплика договорена), whoosh(), playOrchestra(),
 *  playAccompaniment(), isSpeaking(), wait(ms) → Promise, now() → секунды, alive() → bool, silent,
 *  ui {status(text), progress(0..1), paint(tracker)}.
 * Порядок: say(listen) договорил → tuning(true) (окно настройки: фильтр учится) → «вжух» + оркестр, меряем эхо LISTEN_SEC → tuning(false), listening(true) (фильтр замер, ребёнок играет) → say(play) … в конце listening(false)
 * договорил → аккомпанемент, считаем ноты до 5 или PLAY_SEC. Возвращает {stat, aborted}.
 */
export async function runSoundcheck({ mic, say, whoosh, playOrchestra, playAccompaniment, isSpeaking, wait, now, alive, silent, ui }) {
  const tracker = createStatTracker({ isSpeaking });
  let done = false;
  tracker.onDone = () => { done = true; };
  const off = mic.on('onset', (e) => { tracker.onset(e); ui.paint(tracker); });
  const unexpect = mic.expect?.(() => (tracker.phase === 'play' ? [E4_MIDI] : null));
  const out = (aborted) => { off?.(); unexpect?.(); mic.tuning?.(false); mic.listening?.(false); return { stat: tracker.stat, aborted }; };
  try {
    ui.status('Слушаю эхо… Не трогайте струны');
    if (!silent) await say('listen');
    if (!alive()) return out(true);
    tracker.setPhase('listen');
    mic.listening?.(false);
    mic.tuning?.(true); // ребёнок молчит: окно настройки — фильтр эха учится (и сошедшийся тоже)
    if (!silent) { whoosh(); playOrchestra(); }
    const t0 = now();
    while (now() - t0 < LISTEN_SEC) {
      if (!alive()) return out(true);
      tracker.measure(readAec(mic), now());
      ui.progress((now() - t0) / (LISTEN_SEC + PLAY_SEC));
      ui.paint(tracker);
      await wait(250);
    }
    tracker.measure(readAec(mic), now());
    tracker.setPhase('talk');
    mic.tuning?.(false);
    mic.listening?.(true);
    ui.status('Сыграйте первую струну пять раз!');
    if (!silent) await say('play');
    if (!alive()) return out(true);
    tracker.setPhase('play');
    if (!silent) playAccompaniment();
    const p0 = now();
    while (!done && now() - p0 < PLAY_SEC) {
      if (!alive()) return out(true);
      ui.progress((LISTEN_SEC + (now() - p0)) / (LISTEN_SEC + PLAY_SEC));
      await wait(200);
    }
    tracker.setPhase('done');
    if (done) await wait(600);
    ui.paint(tracker);
    return out(false);
  } catch (e) {
    out(true);
    throw e;
  }
}
