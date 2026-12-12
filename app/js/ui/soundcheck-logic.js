// Чистая логика экрана «Проверка звука»: счёт онсетов, заморозка ERLE, итоговая фраза для папы.
export const TARGET_NOTES = 5;
export const GOOD_ERLE_DB = 15;
const BAD_ERLE_DB = 10;
const E4 = 329.63;
const near = (f, ref, c = 50) => f > 0 && Math.abs(1200 * Math.log2(f / ref)) <= c;

/**
 * Итог проверки одной фразой + что делать. kind: great | phones | retry. ok — только «отлично» (5 из 5 нот, ноль ложных).
 * Слова простые, без «ERLE»: папа читает это на планшете.
 */
export function verdictOf({ erleDb, heard, falseEvents }) {
  const measured = erleDb != null;
  if (measured && (erleDb < BAD_ERLE_DB || falseEvents >= 3)) {
    return {
      kind: 'phones', ok: false,
      headline: 'Лучше играть в наушниках: в комнате сильное эхо.',
      advice: 'Включите переключатель «Играем в наушниках» ниже. Или сделайте звук тише и поверните планшет динамиком от гитары.',
    };
  }
  if (measured && erleDb >= GOOD_ERLE_DB && falseEvents === 0 && heard >= TARGET_NOTES) {
    return { kind: 'great', ok: true, headline: 'Всё отлично — можно играть без наушников.', advice: 'Ничего менять не нужно.' };
  }
  return {
    kind: 'retry', ok: false,
    headline: measured ? `Почти получилось: услышано нот ${heard} из ${TARGET_NOTES}.` : 'Проверка не получилась: эхо не удалось измерить.',
    advice: 'Включите микрофон, сделайте звук чуть тише и нажмите «Ещё раз». Первую струну играйте погромче, по одному разу.',
  };
}

/**
 * Счётчик проверки. Фазы: listen (ребёнок молчит), play (играет первую струну), done.
 * Онсеты во время речи Аккордия не считаются ни в одной фазе; ERLE и задержка замораживаются по окончании listen.
 */
export function createStatTracker({ isSpeaking }) {
  const stat = { falseEvents: 0, heard: 0, erleDb: null, delayMs: null };
  let phase = 'idle';
  const t = {
    stat,
    onDone: null,
    get phase() { return phase; },
    setPhase(p) { phase = p; },
    measure(a) {
      if (phase !== 'listen') return; // после фазы «слушаю» играет ребёнок — цифры загрязнены
      if (a?.erleDb != null) stat.erleDb = a.erleDb;
      if (a?.delayMs != null) stat.delayMs = a.delayMs;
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
    reset() { stat.falseEvents = 0; stat.heard = 0; stat.erleDb = null; stat.delayMs = null; phase = 'idle'; },
  };
  return t;
}
