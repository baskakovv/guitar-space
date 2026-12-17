// Запись попыток в навыки (core/skills.js): что вышло, что нет. Тренировочный режим разработчика и подделки без хранилища не пишут.
import { practice } from '../store/progress.js';

export function practiced(app, id, ok) {
  if (app.dev || typeof app.today !== 'function' || typeof app.progress?.update !== 'function') return;
  app.progress.update((s) => practice(s, id, ok, app.today()));
}
