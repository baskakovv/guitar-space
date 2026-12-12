// Шаг play: «я — мы — ты». Смотри (демо со звуком, единственный звук приложения), Вместе (медленно, без звука),
// Сам (ждём струну, счётчик «N из M»). Построен на пульте упражнения (createExerciseView).
import { h } from '../ui/screens.js';
import { createExerciseView, DEFAULT_STEPS } from '../ui/visuals/exercise-view.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { demoSequence } from '../ui/visuals/geometry.js';
import { isFirstPlay } from '../core/lesson.js';
import { createPlayLogic, fingerForTarget } from './play-logic.js';
import { stringFromOnset, ensureMic, micOk, listen, voiceTalking, mutedDuring, createManual } from './mic-util.js';

const ICON_GROUP = (finger) => (finger === 'p' ? 'p' : 'fingers');
const TIPS = {
  p: 'Большой палец толкает струну к полу и останавливается на соседней, более тонкой струне («кочка»). Запястье прямое.',
  fingers: 'Палец берёт струну к ладони и возвращается. Кончик не упирается в соседнюю струну. Указка на 3-й, Средняк на 2-й, Колечко на 1-й.',
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const { targets, count, finger } = step;
  const group = ICON_GROUP(finger);
  const first = ui.lesson?.steps ? isFirstPlay(ui.lesson.steps, ui.info.index, ui.info.from) : true;
  ui.layout('wide');
  ui.pose('explain');
  ui.showDadTip(step.dad ?? TIPS[group]);
  ensureMic(app);

  const host = h('div', { class: 'pl-host' });
  const ctlBar = h('div', { class: 'pl-ctl pl-ctl-left' });
  stage.append(host, ctlBar);
  const view = createExerciseView(host, { targets, count, finger, labels: 'numbers' });
  ui.onCancel(() => view.destroy());

  const lines = common.howTo[group];
  view.setInstruction(step.prompt.text, lines.map((l, i) => ({ ...DEFAULT_STEPS[group][i], text: l.text })));
  const total = targets.length * count;
  const logic = createPlayLogic({ targets, count, startMs: performance.now() });
  const muted = mutedDuring(app, ui);

  let phase = 'demo'; // demo | together | solo | done
  let demoing = false;
  let micWorks = micOk(app);
  let lastWrongSay = -1e9;
  let hits = 0;
  let finish;
  const finished = new Promise((r) => { finish = r; });

  // ---------- кнопки ----------
  const manual = createManual({ onClick: () => { logic.confirm(); view.setProgress(total); end(); } });
  const again = h('button', { class: 'btn btn-ghost pl-again', onclick: () => showAgain() }, '👀 Покажи ещё');
  let drumOn = false;
  const drum = h('button', { class: 'btn btn-ghost pl-drum', hidden: true, 'aria-pressed': 'false', onclick: () => {
    drumOn = !drumOn; drum.setAttribute('aria-pressed', String(drumOn)); drum.classList.toggle('on', drumOn);
  } }, '🥁');
  const tempoCtl = createTempoControl({ tempo: step.tempo ?? 50, onChange: (t) => { togetherTempo = t; ui.say(t < prevT ? common.tempoSlow : common.tempoFast); prevT = t; } });
  let togetherTempo = tempoCtl.get();
  let prevT = togetherTempo;
  tempoCtl.el.hidden = true;
  ctlBar.append(tempoCtl.el, drum, manual.el, again);

  // Где держать кнопки: там, где под пультом есть свободные ≥78 px (слева под дорожкой или справа под картинкой приёма);
  // если пульт занимает всю сцену (шесть струн) — резервируем полосу внизу, пульт сам уменьшится (view.fit).
  let reserved = false; // после резерва не возвращаемся: пульт уже уменьшен, иначе будет «дрожание»
  function placeControls() {
    if (!ui.alive() || reserved) return;
    const hb = host.getBoundingClientRect().bottom;
    const lr = stage.querySelector('.ex-left')?.getBoundingClientRect();
    const rr = stage.querySelector('.ex-right')?.getBoundingClientRect();
    const need = phase === 'together' ? 450 : 260; // ширина кнопок: «Вместе» (темп + барабан) или «Покажи ещё»
    const okL = lr && hb - lr.bottom >= 78 && lr.right - 112 >= need;
    const okR = rr && hb - rr.bottom >= 78 && rr.width >= need;
    const mode = okL ? 'left' : okR ? 'right' : 'reserve';
    ctlBar.classList.toggle('pl-ctl-left', mode === 'left');
    ctlBar.classList.toggle('pl-ctl-right', mode === 'right');
    ctlBar.classList.toggle('pl-ctl-reserve', mode === 'reserve');
    const had = host.classList.contains('pl-reserve');
    host.classList.toggle('pl-reserve', mode === 'reserve');
    if (mode === 'reserve') reserved = true;
    if (had !== (mode === 'reserve')) view.fit?.();
  }
  // новый этап — новая ширина кнопок: снимаем резерв, даём пульту вырасти и меряем заново
  function replace() { reserved = false; host.classList.remove('pl-reserve'); view.fit?.(); ui.later(450, placeControls); ui.later(1300, placeControls); }
  const settle = setInterval(placeControls, 700); // пульт доводит размер сам (fit), поэтому проверяем несколько раз
  ui.onCancel(() => clearInterval(settle));
  ui.later(6000, () => clearInterval(settle));
  if (first) again.hidden = true; // пока идёт «Смотри/Вместе», кнопка не нужна
  if (!micWorks) { manual.show(); manual.note(true); }

  // ---------- демо (единственный звук приложения) ----------
  async function sayHowTo() { for (const l of lines) { if (!ui.alive()) return; await ui.say(l); } }
  async function runDemo(tempo, speak) {
    const prev = phase;
    demoing = true; phase = 'demo';
    muted.on();
    const tasks = [view.demo({ tempo, pluck: (m, w) => app.audio.synth.pluck(m, w), ctx: app.audio.ctx })];
    if (speak) tasks.push(sayHowTo());
    await Promise.all(tasks);
    muted.off();
    demoing = false;
    if (ui.alive() && phase === 'demo') phase = prev === 'demo' ? 'solo' : prev;
  }
  async function showAgain() {
    if (demoing || phase === 'done' || phase === 'together') return;
    ui.say(common.play.again, 'guitar');
    await runDemo(50, false);
  }

  // ---------- микрофон ----------
  listen(app, ui, 'onset', (ev) => {
    if (demoing || voiceTalking(app)) return;
    const string = stringFromOnset(ev);
    if (phase === 'together') {
      if (string != null && string === togetherCur) { view.feedback('hit', string); togetherHits++; }
      return;
    }
    if (phase !== 'solo') return;
    const r = logic.feed({ string, tMs: ev.tMs ?? performance.now() });
    if (r.kind === 'ignored') return;
    micWorks = true;
    if (r.kind === 'hit') {
      hits++;
      view.feedback('hit', string);
      view.setProgress(r.done);
      if (logic.isDone()) return end();
      view.expect(logic.expected());
      if (hits % 4 === 0) ui.say(pick(common.praise), 'celebrate');
      else if (total >= 8 && r.done === Math.floor(total / 2)) ui.say(common.play.half);
    } else if (r.kind === 'wrong') {
      view.feedback('wrong', string);
      const now = performance.now();
      if (now - lastWrongSay > 5000) { lastWrongSay = now; ui.say(common.wrongString[string - 1], 'oops'); }
    }
  });
  const iv = setInterval(() => {
    if (!ui.alive() || phase !== 'solo' || demoing) return;
    if (logic.tick(performance.now()) === 'idle') { manual.show(); ui.idleHint(); }
  }, 1000);
  ui.onCancel(() => clearInterval(iv));

  function end() {
    if (phase === 'done') return;
    phase = 'done';
    view.expect(null);
    manual.hide(); again.hidden = true; tempoCtl.el.hidden = true; drum.hidden = true;
    finish();
  }

  // ---------- Смотри ----------
  let togetherCur = null, togetherHits = 0;
  if (first) {
    await ui.say(step.prompt, 'explain');
    if (!ui.alive()) return { score: null };
    await runDemo(60, true);
    if (!ui.alive()) return { score: null };

    // ---------- Вместе ----------
    phase = 'together';
    replace();
    ui.pose('guitar');
    view.together(true);
    tempoCtl.el.hidden = false; drum.hidden = false; again.hidden = true;
    await ui.say(common.play.together);
    if (!ui.alive()) return { score: null };
    for (const [st] of demoSequence(targets)) {
      togetherCur = st;
      view.expect(st);
      if (drumOn) app.audio.synth.click(app.audio.ctx.currentTime, false);
      await new Promise((r) => ui.later(60000 / togetherTempo, r));
    }
    togetherCur = null;
    view.expect(null);
    view.together(false);
    tempoCtl.el.hidden = true; drum.hidden = true; again.hidden = false;
    if (togetherHits > 0) ui.say(pick(common.praise), 'celebrate');

    // ---------- Сам ----------
    await ui.say(common.play.solo, 'guitar');
    if (!ui.alive()) return { score: null };
  } else {
    ui.say(step.prompt, 'explain'); // не ждём: можно начинать играть
  }
  phase = 'solo';
  replace();
  logic.reset(performance.now());
  view.setProgress(0);
  view.expect(logic.expected());
  await finished;
  if (!ui.alive()) return { score: null };
  ui.say(pick(common.praise), 'celebrate');
  const score = logic.score();
  await ui.setNext();
  return { score };
}
