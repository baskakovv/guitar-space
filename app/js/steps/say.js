// Шаг say: поза, реплика в пузыре, картинка/схема на сцене, затем «Дальше».
import { renderShow } from '../ui/show.js';

export async function run(stage, step, app, ui) {
  ui.pose(step.pose ?? 'explain');
  if (step.show) {
    const sh = renderShow(stage, step.show, app);
    ui.onCancel(() => sh.destroy());
  }
  await ui.say(step);
  await ui.setNext();
  return { score: null };
}
