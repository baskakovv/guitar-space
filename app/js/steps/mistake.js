// Шаг mistake: Аккордий «ошибается», ребёнок кричит «Стоп!» и выбирает верный ответ.
import { h } from '../ui/screens.js';
import { renderShow } from '../ui/show.js';

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  ui.pose('think');
  if (step.show) {
    const box = h('div', { class: 'mk-show' });
    stage.append(box);
    const sh = renderShow(box, step.show, app, { compact: true });
    ui.onCancel(() => sh.destroy());
  }
  const area = h('div', { class: 'mk-area' });
  stage.append(area);

  const stop = h('button', { class: 'btn btn-huge mk-stop' }, '❗ Стоп, ошибка!');
  area.append(stop);
  let stopped = false;
  // подсказка про «Стоп» — только если за ~4 секунды после реплики ребёнок так и не нажал
  ui.say(step.prompt).then(() => { ui.later(4000, () => { if (!stopped) ui.say(common.mistakeWatch); }); });
  const idle = ui.later(30000, () => ui.idleHint());
  await new Promise((r) => stop.addEventListener('click', r, { once: true }));
  clearTimeout(idle);
  stopped = true;
  if (!ui.alive()) return { score: null };
  stop.remove();
  app.audio.synth.chime('success');
  app.voice.stop();
  ui.say(common.mistakeStop, 'guitar');

  let wrong = 0;
  let solved;
  const done = new Promise((r) => { solved = r; });
  const cards = step.options.map((o) => {
    const card = h('button', { class: 'mk-opt' }, o.icon ? h('div', { class: 'mk-opt-icon' }, o.icon) : null, h('div', { class: 'mk-opt-label' }, o.label));
    card.addEventListener('click', () => {
      if (!ui.alive() || card.disabled) return;
      if (o.correct) {
        cards.forEach((c) => { c.disabled = true; });
        card.classList.add('right');
        app.audio.synth.chime('success');
        solved();
      } else {
        wrong++;
        card.disabled = true;
        card.classList.add('wrong');
        ui.say(common.mistakeRetry, 'think');
      }
    });
    return card;
  });
  area.append(h('div', { class: `mk-opts mk-n${cards.length}` }, cards));
  await done;
  await ui.say(step.explain, 'celebrate');
  await ui.setNext();
  return { score: wrong === 0 ? 1 : 0.5 };
}
