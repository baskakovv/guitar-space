// Шаг checklist: большие карточки; нажал — галочка и звон; все отмечены — идём дальше.
import { h } from '../ui/screens.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export async function run(stage, step, app, ui) {
  ui.pose('guitar');
  const total = step.items.length;
  let got = 0;
  let finish;
  const all = new Promise((r) => { finish = r; });
  const cards = step.items.map((it) => {
    const mark = h('div', { class: 'ck-mark' }, '✓');
    const card = h('button', { class: 'ck-card' },
      h('div', { class: 'ck-icon' }, it.icon), h('div', { class: 'ck-label' }, it.label), mark);
    card.addEventListener('click', () => {
      if (card.classList.contains('checked') || !ui.alive()) return;
      card.classList.add('checked');
      app.audio.synth.chime('success');
      if (++got === total) finish();
    });
    return card;
  });
  stage.append(h('div', { class: `ck-grid ck-n${total}` }, cards));
  ui.later(20000, () => ui.say(app.content.common.checklistHow));
  ui.say(step.prompt);
  await all;
  await new Promise((r) => setTimeout(r, 500));
  await ui.say(pick(app.content.common.praise), 'celebrate');
  return { score: null };
}
