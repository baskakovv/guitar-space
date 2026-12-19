// Шаг checkStrings «Проверка струн»: раз в день ребёнок дёргает шесть открытых струн большим пальцем (p), 6→1.
// Каждая загорается зелёным, жёлтым или красным. Если есть не-«ок», просим папу подстроить тюнером (ребёнок колки не крутит).
import { h } from '../ui/screens.js';
import { createTuner, tunerDing } from '../ui/tuner.js';
import { micEnableButton } from '../ui/mic-enable.js';
import { ANIMALS, STRING_NAMES } from '../ui/visuals/geometry.js';
import { createStringCheck, needsDad } from './check-strings-logic.js';
import { stringsCheckedToday, markStringsChecked } from '../store/progress.js';
import { ensureMic, micOk, listen, voiceTalking } from './mic-util.js';

const ORDER = [6, 5, 4, 3, 2, 1];
const ORD = { 1: 'первую', 2: 'вторую', 3: 'третью', 4: 'четвёртую', 5: 'пятую', 6: 'шестую' };

export async function run(stage, step, app, ui) {
  const today = app.today();
  if (stringsCheckedToday(app.progress.get(), today)) return { score: null }; // уже проверяли: ни экрана, ни звука
  const L = app.content.common.strings;
  ui.pose('guitar');
  ui.showDadTip('Раз в день Фёдор проверяет шесть струн. Если какая-то не в строю, подстройте её тюнером: колки ребёнок не крутит.');
  ensureMic(app);

  const circles = {};
  const row = h('div', { class: 'cs-row' }, ORDER.map((s) => {
    const c = h('div', { class: 'cs-str', 'data-state': 'wait', 'aria-label': `Струна ${s}` },
      h('div', { class: 'cs-n' }, String(s)),
      h('div', { class: 'cs-note' }, STRING_NAMES[s]),
      h('div', { class: 'cs-animal' }, ANIMALS[s].emoji));
    circles[s] = c;
    return c;
  }));
  const hint = h('div', { class: 'cs-hint' });
  const actions = h('div', { class: 'cs-actions' });
  const box = h('div', { class: 'cs' }, row, hint, actions);
  stage.append(box);

  const check = createStringCheck({});
  const paintCur = () => {
    const c = check.current();
    for (const s of ORDER) circles[s].classList.toggle('cur', s === c);
    hint.textContent = c ? `Дёрни ${ORD[c]} струну` : '';
  };
  paintCur();

  let wrongSaid = false, louderSaid = false, silentAt = null;
  let finish;
  const done = new Promise((r) => { finish = r; });
  const onVerdict = (s, v) => {
    circles[s].dataset.state = v;
    if (v === 'ok') try { tunerDing(app); } catch { /* звук не обязателен */ }
    silentAt = null;
    paintCur();
    if (check.isDone()) finish();
  };

  if (!micOk(app)) { // микрофона нет: включить или пропустить (проверка не блокирует урок)
    const en = micEnableButton(app, { onOk: () => setTimeout(() => en.remove(), 1500) });
    actions.append(en, h('div', { class: 'cs-cap' }, 'Папа может пропустить шаг: 👨 Для папы'));
  }
  const off = listen(app, ui, 'note', (ev) => {
    if (voiceTalking(app) || !(ev.freq > 0) || check.isDone()) return;
    const r = check.feed({ freq: ev.freq, tMs: ev.tMs ?? performance.now() });
    if (r.wrong && !wrongSaid) { // сыграли не ту струну: мягкая подсказка один раз, цвет не меняем
      wrongSaid = true;
      hint.textContent = `Это ${r.wrong}-я. Нужна ${r.string}-я`;
      ui.later(3500, paintCur);
    }
    if (r.verdict) onVerdict(r.string, r.verdict);
  });
  const timer = setInterval(() => {
    if (!ui.alive() || check.isDone()) return;
    const now = performance.now();
    const cur = check.current();
    if (silentAt !== null) { // «Дёрни сильнее» уже сказано: ещё 8 с, и идём дальше
      if (now - silentAt > 8000) { check.skip(now); onVerdict(cur, 'silent'); }
      return;
    }
    if (check.tick(now) !== 'silent') return;
    if (!louderSaid) { louderSaid = true; silentAt = now; ui.say(L.louder); } // один раз за проверку
    else { check.skip(now); onVerdict(cur, 'silent'); }
  }, 250);
  ui.onCancel(() => clearInterval(timer));

  ui.say(L.intro);
  const end = await done;
  clearInterval(timer); off();
  if (!ui.alive()) return { score: null };

  const sum = check.summary();
  const mark = () => app.progress.update((s) => markStringsChecked(s, today));
  if (!needsDad(sum)) {
    hint.textContent = '';
    mark();
    await ui.say(L.ok, 'celebrate');
    await ui.setNext();
    return { score: null };
  }
  const bad = ORDER.filter((s) => !sum.ok.includes(s)); // проблемные подсвечиваем, зелёные остаются как есть
  for (const s of ORDER) circles[s].classList.toggle('cur', bad.includes(s));
  hint.textContent = `Подстроить: ${bad.join(', ')}`;
  const tunerDone = new Promise((resolve) => {
    const openTuner = () => {
      box.remove(); // тюнер занимает весь шаг
      const tuner = createTuner(stage, {
        strings: bad, mic: app.mic, app, dadButton: true, isTalking: () => voiceTalking(app), ding: () => tunerDing(app, { mute: false }),
        onDone: () => resolve(),
      });
      ui.onCancel(() => tuner.destroy());
    };
    actions.append(h('button', { class: 'btn btn-gold btn-huge cs-btn', onclick: openTuner }, '🎸 Тюнер (для папы)'));
  });
  ui.say(L.dad, 'guitar');
  await tunerDone;
  if (!ui.alive()) return { score: null };
  mark();
  await ui.setNext();
  return { score: null };
}
