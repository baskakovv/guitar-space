// Шаг quiz: «Грамота». Вопрос голосом и текстом, ответ касанием по картинке (струны, рука, цветные ноты). Без микрофона.
import { h } from '../ui/screens.js';
import { renderStrings } from '../ui/visuals/strings.js';
import { renderHand } from '../ui/visuals/hand.js';
import { NOTE_COLORS, SOLFEGE } from '../core/notes.js';
import { inkOn } from '../ui/visuals/svg.js';
import { createQuizLogic, quizLine, quizIs, quizShort, quizSeek } from '../core/quiz-logic.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Подписи на картинке зависят от вопроса: то, о чём спрашивают, не подписано, остальное — подсказки.
const STRING_LABELS = { number: 'none', name: 'numbers', letter: 'names', animal: 'numbers' };

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const hand = step.kind === 'finger' ? (step.hand ?? (typeof step.items[0] === 'number' ? 'left' : 'right')) : undefined;
  const logic = createQuizLogic(step.items);
  ui.layout('wide');
  ui.pose('explain');
  ui.showDadTip(step.dad ?? 'Викторина на касание: микрофон не нужен. Цвета нот и струн те же, что везде. Си на тюнере пишется B, в старых русских песенниках её пишут H.');

  const q = h('div', { class: 'qz-q', 'aria-live': 'polite' });
  const dots = h('div', { class: 'qz-dots' }, step.items.map(() => h('span', { class: 'qz-dot' })));
  const pic = h('div', { class: `qz-pic qz-k-${step.kind}` });
  stage.append(h('div', { class: 'qz' }, h('div', { class: 'qz-head' }, q, dots), pic));

  let view = null, locked = true, token = 0, onTap = () => {};
  ui.onCancel(() => view?.destroy?.());
  const tap = (v) => { if (!locked) onTap(v); };

  if (step.kind === 'string') {
    view = renderStrings(pic, { labels: STRING_LABELS[step.ask], onString: tap });
  } else if (step.kind === 'finger') {
    const show = step.ask === 'name' ? 'letters' : 'names';
    view = renderHand(pic, { hand, show, onFinger: tap });
  } else {
    const plates = NOTES.map((n) => {
      const b = h('button', { class: 'qz-note', 'data-v': n, 'aria-label': `Нота ${SOLFEGE[n]}`, onclick: () => tap(n) },
        h('span', { class: 'qz-note-l' }, step.ask === 'name' ? n : SOLFEGE[n]));
      b.style.setProperty('--c', NOTE_COLORS[n]);
      b.style.setProperty('--ink', inkOn(NOTE_COLORS[n]));
      return b;
    });
    pic.append(h('div', { class: 'qz-notes' }, plates));
    const el = (n) => plates[NOTES.indexOf(n)];
    const mark = (n, cls) => { const e = el(n); if (!e) return; e.classList.remove('hit', 'wrong'); void e.offsetWidth; e.classList.add(cls); ui.later(900, () => e.classList.remove(cls)); };
    view = {
      flash: (n, kind) => mark(n, kind === 'hit' ? 'hit' : 'wrong'),
      setHighlight: (n) => plates.forEach((e) => e.classList.toggle('hint', n != null && e.dataset.v === n)),
      destroy() {},
    };
  }
  const flash = (v, kind) => view.flash(v, kind);
  const hint = (v) => (step.kind === 'string' ? view.setHighlight(v == null ? [] : [v]) : view.setHighlight(v));

  await ui.say(step);
  if (!ui.alive()) return { score: null };

  for (let i = 0; i < step.items.length; i++) {
    if (!ui.alive()) return { score: null };
    const item = logic.current();
    const ask = quizLine(common, step.kind, step.ask, item);
    const is = (v) => quizIs(common, step.kind, v);
    const my = ++token;
    q.textContent = ask?.text ?? '';
    q.classList.remove('pop'); void q.offsetWidth; q.classList.add('pop');
    dots.children[i]?.classList.add('now');
    hint(null);
    const round = new Promise((resolve) => {
      onTap = async (v) => {
        if (locked || my !== token) return;
        const r = logic.answer(v);
        if (r.correct) {
          locked = true;
          flash(v, 'hit');
          dots.children[i]?.classList.remove('now');
          dots.children[i]?.classList.add(r.firstTry ? 'first' : 'done');
          await ui.say(pick(common.quiz.right), 'celebrate');
          if (ui.alive()) await ui.say(is(v));
          resolve();
        } else {
          flash(v, 'wrong');
          locked = true;
          ui.pose('think');
          // коротко: «Это ре. Ищем ля.»
          await ui.say(quizShort(common, step.kind, step.ask, v));
          if (!ui.alive()) return;
          if (logic.attempts() >= 2) { hint(item); await ui.say(common.quiz.look); }
          if (ui.alive()) await ui.say(quizSeek(common, step.kind, step.ask, item));
          locked = false;
        }
      };
    });
    locked = false;
    ui.say(ask, 'think');
    // если долго нет ответа — повторяем вопрос
    // цепочка повторов не обрывается, если в момент срабатывания шаг занят: просто пропускаем этот раз
    const again = () => ui.later(20000, () => { if (my !== token) return; if (!locked) ui.say(ask); again(); });
    again();
    await round;
  }
  token++; // останавливает таймер повтора вопроса
  if (!ui.alive()) return { score: null };
  locked = true;
  return { score: logic.score() };
}
