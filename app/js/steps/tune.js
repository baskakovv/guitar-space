// Шаг tune: тот же тюнер, что и на экране «Тюнер», но со струнами урока и кнопкой «Папа настроил ✓».
import { createTuner } from '../ui/tuner.js';
import { ensureMic, voiceTalking } from './mic-util.js';

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  ui.pose('guitar');
  ui.showDadTip('Первый раз колки крутите вы: чуть-чуть, слушая звук. Стрелка вправо: струна выше нужного, влево: ниже. «Папа настроил ✓» пропускает проверку.');
  ensureMic(app);
  let finish;
  const done = new Promise((r) => { finish = r; });
  let lastSay = -1e9;
  const say = (l, pose) => { const now = performance.now(); if (now - lastSay > 8000) { lastSay = now; ui.say(l, pose); } };
  const tuner = createTuner(stage, {
    strings: step.strings, mic: app.mic, dadButton: true, isTalking: () => voiceTalking(app), onDone: () => finish(),
    onEvent: ({ kind }) => {
      if (kind === 'low') say(common.tuneUp);
      else if (kind === 'high') say(common.tuneDown);
      else if (kind === 'other') say(common.tuner.other);
      else if (kind === 'advance') say(common.tuned[Math.floor(Math.random() * common.tuned.length)], 'celebrate');
    },
  });
  ui.onCancel(() => tuner.destroy());
  await ui.say(step.prompt);
  if (!ui.alive()) return { score: null };
  await done;
  if (!ui.alive()) return { score: null };
  await ui.say(common.tuner.done, 'celebrate');
  await ui.setNext();
  return { score: null };
}
