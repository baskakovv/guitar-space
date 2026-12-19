// Шаг tune: тот же тюнер, что и на экране «Тюнер», но со струнами урока и кнопкой «Папа настроил ✓».
import { createTuner, tunerDing } from '../ui/tuner.js';
import { h } from '../ui/screens.js';
import { ensureMic, micOk, voiceTalking } from './mic-util.js';
import { micEnableButton } from '../ui/mic-enable.js';

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  ui.pose('guitar');
  ui.showDadTip('Первый раз колки крутите вы: чуть-чуть, слушая звук. Стрелка вправо: струна выше нужного, влево: ниже. «Папа настроил ✓» пропускает проверку.');
  ensureMic(app);
  let finish;
  const done = new Promise((r) => { finish = r; });
  // Аккордий — только вступление и итог: пока он говорит, тюнер не слушает (стрелка не должна замирать)
  const tuner = createTuner(stage, {
    strings: step.strings, mic: app.mic, app, dadButton: true, isTalking: () => voiceTalking(app), onDone: () => finish(), ding: () => tunerDing(app, { mute: false }),
  });
  ui.onCancel(() => tuner.destroy());
  const noMic = !micOk(app);
  if (noMic) { // подпись внутри правой панели, под струнами и над кнопкой: колонок не прибавляется
    const cap = h('div', { class: 'tn-nomic' }, common.tuneNoMic.text);
    const en = micEnableButton(app, { onOk: () => { cap.remove(); setTimeout(() => en.remove(), 1500); } });
    const dad = tuner.side?.querySelector?.('.tn-dad');
    if (dad) dad.before(cap, en); else (tuner.side ?? stage).append(cap, en);
  }
  await ui.say(step.prompt);
  if (noMic && ui.alive()) ui.say(common.tuneNoMic); // голосом один раз
  if (!ui.alive()) return { score: null };
  await done;
  if (!ui.alive()) return { score: null };
  await ui.say(common.tuner.done, 'celebrate');
  await ui.setNext();
  return { score: null };
}
