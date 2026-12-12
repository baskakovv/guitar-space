// Заглушка для типов шагов, которых ещё нет (упражнения со слухом и игрой придут позже).
import { h } from '../ui/screens.js';

export async function run(stage, step, app, ui) {
  ui.pose('think');
  stage.append(h('div', { class: 'panel center-panel soon-card' },
    h('div', { class: 'soon-icon' }, '🔧'),
    h('div', { class: 'soon-title' }, 'Это задание ещё строится')));
  await ui.say(step.prompt ?? app.content.common.soonStep);
  await ui.setNext();
  return { score: null };
}
