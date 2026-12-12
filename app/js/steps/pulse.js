// Шаг pulse: большое сердце пульсирует с метрономом; Фёдор шагает/хлопает/касается, оценка judgePulse.
import { h } from '../ui/screens.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { judgePulse } from './echo-logic.js';
import { ensureMic, listen, voiceTalking, mutedDuring } from './mic-util.js';

const COUNT_IN = 4;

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
  const muted = mutedDuring(app, ui);

  let tempo = step.tempo;
  const tempoCtl = createTempoControl({ tempo, onChange: (t) => { tempo = t; } });
  const heart = h('button', { class: 'pulse-heart', 'aria-label': 'Сердце корабля' }, h('span', { class: 'pulse-heart-ico' }, '❤️'));
  const count = h('div', { class: 'pulse-count' });
  const hintTxt = { step: 'Шагай на месте: левая, правая…', clap: 'Хлопай в такт или нажимай на сердце', tap: 'Нажимай на сердце в такт' }[action];
  const sub = h('div', { class: 'pulse-sub' }, hintTxt);
  stage.append(h('div', { class: 'pl-host pulse-host' }, h('div', { class: 'pulse-stage' }, heart, count), sub), h('div', { class: 'pl-ctl' }, tempoCtl.el));

  let taps = [];
  let recording = false;
  const mpb = () => 60000 / tempo;
  const addTap = (t) => {
    heart.classList.add('tapped'); setTimeout(() => heart.classList.remove('tapped'), 120);
    if (recording) taps.push(t);
  };
  heart.addEventListener('pointerdown', (e) => { e.preventDefault(); addTap(performance.now()); });
  listen(app, ui, 'onset', (ev) => { if (action === 'clap' && !voiceTalking(app)) addTap(ev.tMs ?? performance.now()); });

  const beat = (i, audible) => {
    heart.classList.remove('beat'); void heart.offsetWidth; heart.classList.add('beat');
    if (audible) app.audio.synth.click(app.audio.ctx.currentTime, i % 4 === 0);
  };

  async function runOnce() {
    taps = []; recording = false;
    // «хлопай» — щелчки только на вступлении: иначе микрофон услышит их как хлопки
    const clickAlways = action !== 'clap';
    sub.textContent = 'Приготовься…';
    for (let i = COUNT_IN; i >= 1; i--) {
      count.textContent = String(i);
      muted.on();
      beat(0, true);
      await new Promise((r) => ui.later(mpb(), r));
      if (!ui.alive()) return null;
    }
    muted.off();
    sub.textContent = hintTxt;
    recording = true;
    for (let i = 0; i < beats; i++) {
      count.textContent = `${i + 1} из ${beats}`;
      beat(i, clickAlways);
      await new Promise((r) => ui.later(mpb(), r));
      if (!ui.alive()) return null;
    }
    recording = false;
    count.textContent = '';
    return action === 'step' ? null : taps.length >= Math.max(3, Math.floor(beats / 2)) ? judgePulse(taps, mpb()) : null;
  }

  await ui.say(step.prompt);
  if (!ui.alive()) return { score: null };
  let res = await runOnce();
  if (!ui.alive()) return { score: null };
  let score = null;
  if (res) {
    if (res.steady) score = 1;
    else {
      await ui.say(L.again, 'think');
      res = await runOnce();
      if (!ui.alive()) return { score: null };
      score = res ? (res.steady ? 1 : 0.6) : null;
    }
  }
  app.audio.synth.chime('success');
  await ui.say(L.steady, 'celebrate');
  await ui.setNext();
  return { score };
}
