// Шаг press «Как прижимать струну»: для каждой сцены Аккордий говорит реплику, потом идёт анимация (ui/visuals/press-scene.js),
// потом «🔁 Ещё раз» (та же сцена заново, без реплики) и «Дальше ▶» (следующая сцена, после последней — конец шага).
// «Дальше» остаётся на экране и во время повтора: нажали — повтор обрывается, идём дальше. Касание сцены после конца — тоже повтор.
// Шаг не оценивается: {score: null}.
import { h } from '../ui/screens.js';
import { createPressScene } from '../ui/visuals/press-scene.js';

const DAD = 'Анимация: номер пальца = номер лада (пальцы стоят, а не прыгают), палец «домиком» и кончиком, большой палец за грифом, прижимать сразу перед железной полоской. Звук в анимации: дребезг — далеко от полоски, глухо — на полоске, звенит — у полоски. «🔁 Ещё раз» повторяет сцену.';
const never = new Promise(() => {});

export async function run(stage, step, app, ui) {
  ui.layout('wide');
  ui.showDadTip(step.dad ?? DAD);
  let onAgain = null;
  const again = h('button', { class: 'btn btn-ghost pr-again', hidden: true, onclick: () => { again.hidden = true; onAgain?.(); } }, '🔁 Ещё раз');
  const sceneEl = h('div', { class: 'pr-scene', onclick: () => { if (!again.hidden) again.click(); } });
  stage.append(h('div', { class: 'pr' }, sceneEl, h('div', { class: 'pr-ctl' }, again)));
  // Аккордий в углу откликается на такт: ✓ — радуется, ✗ — «ой»
  const scene = createPressScene(sceneEl, { app, onEvent: (e) => { if (e.type === 'beat') ui.pose(e.beat.mark === 'ok' ? 'celebrate' : e.beat.mark === 'bad' ? 'oops' : 'explain'); } });
  ui.onCancel(() => scene.destroy());
  ui.hotkeys?.bind({ again });

  for (const sc of step.scenes) {
    await ui.say(sc.line, 'explain');
    if (!ui.alive()) return { score: null };
    let next = null; // «Дальше» этой сцены: один на все повторы
    for (;;) {
      again.hidden = true;
      const played = await Promise.race([scene.play(sc.id).then(() => 'done'), next ?? never]);
      if (!ui.alive()) return { score: null };
      if (played === 'next') { scene.stop(); break; }
      again.hidden = false;
      next ??= ui.setNext().then(() => 'next');
      const choice = await Promise.race([next, new Promise((r) => { onAgain = () => r('again'); })]);
      onAgain = null;
      if (!ui.alive()) return { score: null };
      if (choice === 'next') break;
    }
  }
  again.hidden = true;
  return { score: null };
}
