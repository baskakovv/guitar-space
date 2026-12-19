// Шаг pulse: большое сердце пульсирует с метрономом; Фёдор шагает/хлопает/касается, оценка judgePulse.
import { h } from '../ui/screens.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { judgePulse, rhythmTolerances } from './echo-logic.js';
import { createRoundGate } from './pulse-logic.js';
import { startTempo } from '../core/tempo.js';
import { ensureMic, listen, voiceTalking, muteFor, micTime } from './mic-util.js';
import { countIn } from '../core/perform.js';
import { createCountStrip } from '../ui/count-strip.js';

const COUNT_IN = countIn(4).bars * 4; // два такта счёта, как перед песней
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const L = common.pulseLines;
  const { action, beats } = step;
  ui.layout('wide');
  ui.pose('guitar');
  ui.showDadTip(action === 'step'
    ? 'Пульс: Фёдор шагает на месте в такт сердцу. Здесь важно чувство ровной доли, оценки нет.'
    : 'Пульс: хлопать или нажимать в такт сердцу. Если не получается ровно, сделайте темп медленнее кнопкой с черепашкой.');
  ensureMic(app);

  let tempo = startTempo(step.tempo, app.progress.get().settings);
  const tempoCtl = createTempoControl({ tempo, onChange: (t) => { tempo = t; } });
  const heart = h('button', { class: 'pulse-heart', 'aria-label': 'Сердце корабля' }, h('span', { class: 'pulse-heart-ico' }, '❤️'));
  const count = h('div', { class: 'pulse-count' });
  const hintTxt = { step: 'Шагай на месте: левая, правая…', clap: 'Хлопай в такт или нажимай на сердце', tap: 'Нажимай на сердце в такт' }[action];
  const sub = h('div', { class: 'pulse-sub' }, hintTxt);
  ui.hotkeys?.bind({ slower: tempoCtl.down, faster: tempoCtl.up });
  const stageEl = h('div', { class: 'pulse-stage' }, heart, count);
  // сбился — сразу заново с отсчёта: без реплик, попытка не тратится
  const restartBtn = h('button', { class: 'btn btn-ghost pulse-restart', hidden: true, onclick: () => gate.begin() }, '⟲ Заново');
  stage.append(h('div', { class: 'pl-host pulse-host' }, stageEl, sub), h('div', { class: 'pl-ctl' }, tempoCtl.el, restartBtn));
  let strip = null;
  ui.onCancel(() => strip?.destroy());

  let taps = [];
  let recording = false;
  let src = null; // кто стучит в этом круге: экран или микрофон — стук по сердцу микрофон тоже слышит, дважды не считаем
  const mpb = () => 60000 / tempo;
  const addTap = (t) => {
    heart.classList.add('tapped'); setTimeout(() => heart.classList.remove('tapped'), 120);
    if (recording) taps.push(t);
  };
  const screenTap = (t) => { if (recording && src === 'mic') return; if (recording) src = 'screen'; addTap(t); };
  heart.addEventListener('pointerdown', (e) => { e.preventDefault(); screenTap(e.timeStamp > 0 ? e.timeStamp : performance.now()); });
  // Пробел на клавиатуре — то же касание сердца; во время счёта и игры Пробел наш (не «Стоп»)
  ui.hotkeys?.bind({ tap: (t) => { if (!recording && strip === null) return false; screenTap(t); return true; } });
  listen(app, ui, 'onset', (ev) => { if (action !== 'clap' || voiceTalking(app) || !recording || src === 'screen') return; src = 'mic'; addTap(micTime(app, ev)); });

  const beat = (i, audible) => {
    heart.classList.remove('beat'); void heart.offsetWidth; heart.classList.add('beat');
    if (audible) app.audio.synth.click(app.audio.ctx.currentTime, i % 4 === 0);
  };

  // Объяснение открыто: круг обрывается, «Понятно» — круг заново с отсчёта (иначе в записи дыра и ровность посчитана неверно)
  const gate = createRoundGate();
  ui.onExplain({ pause() { recording = false; gate.pause(); }, resume() { gate.resume(); } });
  const ABORT = Symbol('abort');

  async function runOnce() {
    const my = gate.begin();
    taps = []; recording = false; src = null;
    // «хлопай» — щелчки только на вступлении: иначе микрофон услышит их как хлопки
    const clickAlways = action !== 'clap';
    sub.textContent = 'Приготовься…';
    muteFor(app, COUNT_IN * mpb() + 300); // щелчки вступления не должны читаться как хлопки
    strip?.destroy(); strip = createCountStrip({ beatsPerBar: 4, bars: COUNT_IN / 4 }); stageEl.append(strip.el); count.textContent = '';
    for (let i = 0; i < COUNT_IN * 2; i++) {
      strip.at(i / 2);
      if (i % 2 === 0) beat(i / 2, true);
      await new Promise((r) => ui.later(mpb() / 2, r));
      if (!ui.alive()) return null;
      if (!gate.alive(my)) { strip.destroy(); strip = null; return ABORT; }
    }
    strip.destroy(); strip = null;
    sub.textContent = hintTxt;
    recording = true;
    for (let i = 0; i < beats; i++) {
      count.textContent = `${i + 1} из ${beats}`;
      beat(i, clickAlways);
      await new Promise((r) => ui.later(mpb(), r));
      if (!ui.alive()) return null;
      if (!gate.alive(my)) return ABORT;
    }
    recording = false;
    count.textContent = '';
    return action === 'step' ? null : taps.length >= Math.max(3, Math.floor(beats / 2)) ? judgePulse(taps, mpb(), rhythmTolerances(app.progress.get().settings).pulse, { beats }) : null;
  }

  /** Круг с повтором после паузы: пауза не тратит попытку. */
  async function attempt() {
    for (;;) {
      restartBtn.hidden = false;
      const r = await runOnce();
      restartBtn.hidden = true;
      if (r !== ABORT) return r;
      await gate.whenResumed();
      if (!ui.alive()) return null;
    }
  }

  await ui.say(step.prompt);
  if (!ui.alive()) return { score: null };
  let res = await attempt();
  if (!ui.alive()) return { score: null };
  let score = null;
  if (res) {
    if (res.steady) score = 1;
    else {
      await ui.say(L.again, 'think');
      res = await attempt();
      if (!ui.alive()) return { score: null };
      // неровно — 0,6 за старание; касаний заметно больше или меньше, чем ударов (колотил «пулемётом») — 0,3
      score = res ? (res.steady ? 1 : res.count != null ? 0.3 : 0.6) : null;
    }
  }
  if (score === 1) { app.audio.synth.chime('success'); await ui.say(L.steady, 'celebrate'); }
  else await ui.say(pick(common[score == null ? 'praise' : 'almost']), 'celebrate');
  await ui.setNext();
  return { score };
}
