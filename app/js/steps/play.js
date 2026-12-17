// Шаг play: «я — мы — ты». Смотри (демо со звуком, единственный звук приложения), Вместе (медленно, без звука),
// Сам (ждём струну, счётчик «N из M»). Построен на пульте упражнения (createExerciseView).
import { h } from '../ui/screens.js';
import { createExerciseView, DEFAULT_STEPS } from '../ui/visuals/exercise-view.js';
import { explain } from '../ui/explain.js';
import { fingerTerm } from '../core/terms.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { demoSequence, fingersUsed } from '../ui/visuals/geometry.js';
import { isFirstPlay } from '../core/lesson.js';
import { startTempo } from '../core/tempo.js';
import { createPlayLogic } from './play-logic.js';
import { stringFromOnset, openMidis, ensureMic, micOk, listen, voiceTalking, muteFor, createManual } from './mic-util.js';

const ICON_GROUP = (finger) => (finger === 'p' ? 'p' : 'fingers');
const TIPS = {
  p: 'Большой палец толкает струну к полу и останавливается на соседней, более тонкой струне. Запястье прямое.',
  fingers: 'Палец берёт струну к ладони и возвращается. Кончик не упирается в соседнюю струну. Указательный на 3-й, средний на 2-й, безымянный на 1-й.',
};
// у карты пальцев по струнам (finger: {3:'p', 1:'im'}) подсказка папе без привязки «палец = струна»
const TIP_FINGERS_MAP = 'Палец берёт струну к ладони и возвращается. Если у струны написано «im», указательный и средний играют по очереди, как ходьба. Кончик не упирается в соседнюю струну.';
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const { targets, count, finger } = step;
  const mapMode = typeof finger === 'object';
  const used = fingersUsed(finger, targets, count);
  const groups = [...new Set(used.map(ICON_GROUP))]; // какие «Что делать» нужны, в порядке появления
  const group = groups[0];
  const first = ui.lesson?.steps ? isFirstPlay(ui.lesson.steps, ui.info.index, ui.info.from) : true;
  ui.layout('wide');
  ui.pose('explain');
  ui.showDadTip(step.dad ?? groups.map((g) => (mapMode && g === 'fingers' ? TIP_FINGERS_MAP : TIPS[g])).join(' '));
  ensureMic(app);

  const host = h('div', { class: 'pl-host' });
  const ctlBar = h('div', { class: 'pl-ctl pl-ctl-left' });
  stage.append(host, ctlBar);
  const settingsNow = () => app.progress.get().settings;
  let phase = 'init'; // init | demo | together | solo | done
  // «Нажми — объясню»: голос звучит всегда; пока карточка открыта, микрофон глух, шаг стоит (см. ui.onExplain ниже)
  const openExplain = (item) => (settingsNow().explainTaps === false ? Promise.resolve() : explain(item, { app }));
  const view = createExerciseView(host, {
    targets, count, finger, labels: 'numbers',
    legend: settingsNow().fingerLegend !== false,
    onExplain: settingsNow().explainTaps === false ? undefined : (key) => openExplain(fingerTerm(common, key)),
    onStepTap: settingsNow().explainTaps === false ? undefined : (st, i) => {
      const l = (st.group ? common.howTo[st.group] : null)?.[i] ?? stepsSrc[st.text]; // шаг карточки → его строка howTo
      if (l?.explain) openExplain({ ...l, icon: st.icon }).then(() => { if (ui.alive()) return view.showStep(i); });
    },
  });
  ui.onCancel(() => view.destroy());

  const stepsSrc = {}; for (const g of groups) for (const l of common.howTo[g]) stepsSrc[l.text] = l;
  const stepsFor = (g) => common.howTo[g].map((l, i) => ({ ...DEFAULT_STEPS[g][i], text: l.text, group: g }));
  view.setInstruction(step.prompt.text, mapMode ? Object.fromEntries(groups.map((g) => [g, stepsFor(g)])) : stepsFor(group));
  const lines = groups.flatMap((g) => common.howTo[g]); // «Смотри»: howTo каждого из нужных пальцев один раз
  const total = targets.length * count;
  const logic = createPlayLogic({ targets, count, startMs: performance.now() });
  const settings = app.progress.get().settings;

  let demoing = false;
  let lastWrongSay = -1e9;
  let hits = 0;
  let finish;
  const finished = new Promise((r) => { finish = r; });

  // ---------- кнопки ----------
  const manual = createManual({ app, ui, onClick: () => { logic.confirm(); view.setProgress(total); end(); } });
  const again = h('button', { class: 'btn btn-ghost pl-again', 'aria-label': 'Покажи ещё', onclick: () => showAgain() }, '👀', h('span', { class: 'lbl' }, 'Покажи ещё'));
  let drumOn = false;
  const drum = h('button', { class: 'btn btn-ghost pl-drum', hidden: true, 'aria-pressed': 'false', onclick: () => {
    drumOn = !drumOn; drum.setAttribute('aria-pressed', String(drumOn)); drum.classList.toggle('on', drumOn);
  } }, '🥁');
  const tempoCtl = createTempoControl({ compact: true, tempo: startTempo(step.tempo ?? 50, settings), onChange: (t) => { togetherTempo = t; ui.say(t < prevT ? common.tempoSlow : common.tempoFast); prevT = t; } });
  let togetherTempo = tempoCtl.get();
  let prevT = togetherTempo;
  tempoCtl.el.hidden = true;
  ctlBar.append(tempoCtl.el, drum, manual.el, again);
  ui.hotkeys?.bind({ demo: again, slower: tempoCtl.down, faster: tempoCtl.up, metro: drum }); // D — «Покажи ещё» (R у плеера: шаг заново), ← → темп (в «Вместе»), M — щелчки

  // Где держать кнопки: сначала слева под дорожкой, потом справа под картинкой приёма (от левого края колонки до края
  // сцены); кнопки пробуем на месте и меряем, не налезают ли они на колонку. Если нигде нет места (шесть струн) —
  // резервируем полосу внизу, пульт сам уменьшится (view.fit).
  let reserved = false; // после резерва не возвращаемся в этом этапе: иначе будет «дрожание»
  const setMode = (m) => ['left', 'right', 'reserve'].forEach((k) => ctlBar.classList.toggle(`pl-ctl-${k}`, k === m));
  function placeControls() {
    if (!ui.alive() || reserved) return;
    const hr = host.getBoundingClientRect();
    const lr = stage.querySelector('.ex-left')?.getBoundingClientRect();
    const rr = stage.querySelector('.ex-right')?.getBoundingClientRect();
    const fits = (mode) => {
      const col = mode === 'left' ? lr : rr;
      if (!col) return false;
      setMode(mode);
      // справа допускаем заход на 72 px в угол дорожки: иначе тесный ряд «темп + 🥁 + 👀» не помещается в одну строку
      ctlBar.style.maxWidth = mode === 'left' ? `${Math.max(0, lr.right - 112)}px` : `${Math.max(0, hr.right - rr.left - 8 + 72)}px`;
      return ctlBar.getBoundingClientRect().top >= col.bottom - 2;
    };
    const mode = fits('left') ? 'left' : fits('right') ? 'right' : 'reserve';
    setMode(mode);
    if (mode === 'reserve') ctlBar.style.maxWidth = '';
    const had = host.classList.contains('pl-reserve');
    host.classList.toggle('pl-reserve', mode === 'reserve');
    if (mode === 'reserve') reserved = true;
    if (had !== (mode === 'reserve')) view.fit?.();
  }
  // новый этап — другие кнопки: снимаем резерв, даём пульту вырасти и меряем заново
  function replace() { ctlBar.classList.toggle('compact', phase === 'together'); reserved = false; host.classList.remove('pl-reserve'); view.fit?.(); ui.later(450, placeControls); ui.later(1300, placeControls); }
  const settle = setInterval(placeControls, 700); // пульт доводит размер сам (fit), поэтому проверяем несколько раз
  ui.onCancel(() => clearInterval(settle));
  ui.later(6000, () => clearInterval(settle));
  if (!micOk(app)) { manual.show(); manual.note(true); }

  // ---------- демо (единственный звук приложения) ----------
  async function sayHowTo() { for (const l of lines) { if (!ui.alive()) return; await ui.say(l); } }
  let againP = null;
  async function runDemo(tempo, speak) {
    const prev = phase;
    demoing = true; phase = 'demo';
    app.audio?.synth?.cancel?.(); // прежняя демонстрация (R/D нажали посреди неё) не должна звучать поверх новой
    // микрофон глухой, пока звучит демо и хвост последней струны
    muteFor(app, demoSequence(targets).length * (60000 / tempo) + 450 + 1200);
    const tasks = [view.demo({ tempo, pluck: (m, w) => app.audio.synth.pluck(m, w), ctx: app.audio.ctx })];
    if (speak) tasks.push(sayHowTo());
    await Promise.all(tasks);
    demoing = false;
    if (!ui.alive()) return;
    if (phase === 'demo') phase = prev === 'init' || prev === 'demo' ? 'solo' : prev;
    if (phase === 'solo') { logic.reset(performance.now()); view.expect(logic.expected()); } // подсветка ожидаемой струны на месте, «подсказка о бездействии» не сразу
  }
  async function showAgain() {
    if (demoing || phase === 'done' || phase === 'init') return;
    const inTogether = phase === 'together';
    if (inTogether) tToken++; // круг «Вместе» остановится и начнётся заново после показа
    ui.say(common.play.again, 'guitar');
    againP = runDemo(startTempo(50, settings), false);
    await againP;
  }

  // ---------- микрофон ----------
  listen(app, ui, 'onset', (ev) => {
    if (demoing) return;
    const string = stringFromOnset(ev);
    // во время реплики Аккордия ловим только ожидаемую струну: звук его голоса не должен засчитываться, а настоящая нота не должна теряться
    if (voiceTalking(app) && !(phase === 'solo' ? string === logic.expected() : string === togetherCur)) return;
    if (phase === 'together') {
      if (string != null && string === togetherCur) { view.feedback('hit', string); togetherHits++; }
      return;
    }
    if (phase !== 'solo') return;
    const r = logic.feed({ string, tMs: ev.tMs ?? performance.now() });
    if (r.kind === 'ignored') return;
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
  }, () => openMidis([phase === 'together' ? togetherCur : phase === 'solo' ? logic.expected() : null]));
  const iv = setInterval(() => {
    if (!ui.alive() || phase !== 'solo' || demoing || app.explainPaused) return;
    if (logic.tick(performance.now()) === 'idle') { if (!micOk(app)) manual.show(); ui.idleHint(); } // при работающем микрофоне — только подсказка: дальше играем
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
  let togetherCur = null, togetherHits = 0, tToken = 0;
  // Объяснение открыто: подсказка о бездействии и засчитывание стоят, круг «Вместе» останавливается;
  // «Понятно» — отсчёт бездействия заново, ожидаемая струна на месте, круг «Вместе» идёт с начала.
  let resumeRound = null;
  ui.onExplain({
    pause() {
      logic.pause();
      if (phase === 'together') { tToken++; againP = new Promise((r) => { resumeRound = r; }); }
    },
    resume() {
      logic.resume(performance.now());
      if (phase === 'solo') view.expect(logic.expected());
      resumeRound?.(); resumeRound = null;
    },
  });
  if (first) {
    await ui.say(step.prompt, 'explain');
    if (!ui.alive()) return { score: null };
    await runDemo(startTempo(60, settings), true);
    if (!ui.alive()) return { score: null };

    // ---------- Вместе ----------
    phase = 'together';
    replace();
    ui.pose('guitar');
    view.together(true);
    tempoCtl.el.hidden = false; drum.hidden = false; again.hidden = false;
    await ui.say(common.play.together);
    if (!ui.alive()) return { score: null };
    for (;;) {
      const my = ++tToken;
      let finishedRound = true;
      for (const [st] of demoSequence(targets)) {
        if (my !== tToken || !ui.alive()) { finishedRound = false; break; }
        togetherCur = st;
        view.expect(st);
        if (drumOn) app.audio.synth.click(app.audio.ctx.currentTime, false);
        await new Promise((r) => ui.later(60000 / togetherTempo, r));
      }
      if (finishedRound && my === tToken) break;
      if (!ui.alive()) return { score: null };
      togetherCur = null;
      await againP; // «Покажи ещё» прервал круг: ждём показ и идём по кругу заново
      phase = 'together';
      view.together(true);
    }
    togetherCur = null;
    view.expect(null);
    view.together(false);
    tempoCtl.el.hidden = true; drum.hidden = true;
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
