// Шаг ear: «Угадай на слух». Звук — через synth.pluck; ответ касанием, а в which-string можно сыграть эту струну.
import { h } from '../ui/screens.js';
import { chordMidis } from '../core/chords.js';
import { OPEN_STRINGS, stringColor } from '../core/notes.js';
import { ANIMALS } from '../ui/visuals/geometry.js';
import { makeEarRounds, earMode, createThrottle, EAR_IDLE_MS } from './ear-logic.js';
import { stringFromOnset, openMidis, listen, muteFor, voiceTalking, micOk } from './mic-util.js';

const OPT = {
  high: { icon: '🦟', label: 'Высокий' }, low: { icon: '🐻', label: 'Низкий' },
  up: { icon: '⬆️', label: 'Выше' }, down: { icon: '⬇️', label: 'Ниже' },
  major: { icon: '☀️', label: 'Светлый' }, minor: { icon: '🌙', label: 'Грустный' },
  same: { icon: '🟰', label: 'Одинаково' }, different: { icon: '↔️', label: 'Разные' },
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const rounds = makeEarRounds(step.game, step.chords ?? step.strings, step.rounds);
  ui.pose('think');
  ui.showDadTip('Игра на слух: Фёдор слушает звук и выбирает ответ. Можно закрыть глаза. В игре «какая струна» можно сыграть ответ на гитаре.');
  const info = h('div', { class: 'ear-info' });
  const replay = h('button', { class: 'btn btn-teal ear-replay' }, '🔊 Ещё раз');
  const opts = h('div', { class: 'ear-opts' });
  stage.append(h('div', { class: 'ear-wrap' }, info, replay, opts));

  let label = '', cur = null, locked = false, firstTry = true, correct = 0, resolveRound;

  function playRound(r) {
    app.audio?.synth?.cancel?.(); // повторное «Ещё раз» не накладывает раунды
    const base = app.audio.ctx.currentTime + 0.15;
    muteFor(app, 150 + (step.chords ? 2 : r.play.length) * 1000 + 1400); // один общий таймер: повторное нажатие «Ещё раз» продлевает глушение
    const ring = (midi, at) => app.audio.synth.pluck(midi, at, { dur: 1.2 });
    // аккорд звучит перебором, потом весь сразу: так слышно, светлый он или грустный
    r.play.forEach((x, i) => (step.chords ? chordMidis(x).forEach((m, k) => { ring(m, base + k * 0.28); ring(m, base + 1.1); }) : ring(OPEN_STRINGS[x - 1].midi, base + i * 1.0)));
    info.classList.remove('beat'); void info.offsetWidth; info.classList.add('beat');
    info.textContent = `${label} ${r.play.length === 2 ? '🎵 … 🎵' : '🎵'}`;
  }
  function answer(val) {
    if (!cur || locked) return;
    const card = [...opts.children].find((c) => c.dataset.v === val);
    if (!card) return; // ответ микрофона вне вариантов (чужая струна, шум): не штрафуем и не падаем
    if (val === cur.answer) {
      locked = true;
      card.classList.add('right');
      if (firstTry) correct++;
      app.audio.synth.chime('success');
      const key = { high: 'high', low: 'low', up: 'up', down: 'down', same: 'same', different: 'different', major: 'major', minor: 'minor' }[cur.answer];
      const line = common.ear[key];
      (async () => {
        if (line) await ui.say(line, 'celebrate'); else await ui.say(pick(common.praise), 'celebrate');
        resolveRound();
      })();
    } else {
      firstTry = false;
      card.classList.add('wrong'); card.disabled = true;
      ui.say(pick(common.retry), 'think');
    }
  }
  // режим игры: молчание ~12 с — повторить «Сыграй…» и подсказку; нераспознанная нота — мягкий намёк без голоса, не чаще раза в 5 с
  let playMode = false, idleT = 0;
  const unheard = createThrottle(5000);
  const stopIdle = () => clearTimeout(idleT);
  const armIdle = () => {
    stopIdle();
    if (!playMode) return;
    idleT = ui.later(EAR_IDLE_MS, async () => {
      if (!playMode || locked) return;
      if (common.earLines.play) await ui.say(common.earLines.play);
      if (!locked) ui.idleHint?.();
    });
  };
  ui.onCancel(stopIdle);
  function notHeard() {
    if (!unheard.allow()) return;
    const was = info.textContent;
    info.textContent = 'Не расслышал — ещё раз';
    opts.classList.remove('shake'); void opts.offsetWidth; opts.classList.add('shake');
    ui.later(1800, () => { if (info.textContent === 'Не расслышал — ещё раз') info.textContent = was; });
  }
  listen(app, ui, 'onset', (ev) => {
    if (step.game !== 'which-string' || !cur || locked || voiceTalking(app)) return;
    const st = stringFromOnset(ev);
    if (st != null && cur.options.includes(String(st))) { armIdle(); answer(String(st)); }
    else if (playMode) notHeard(); // не считаем ошибкой
  }, () => (playMode && cur && !locked ? openMidis(cur.options.map(Number)) : null));
  replay.addEventListener('click', () => { if (cur) playRound(cur); });

  await ui.say(step.prompt);
  if (!ui.alive()) return { score: null };
  await ui.say(common.earLines.listen);
  if (step.game === 'which-string') { await ui.say(rounds.length && earMode({ micOk: micOk(app), options: rounds[0].options }) === 'play' ? common.earLines.play : common.earLines.touch); }
  for (let i = 0; i < rounds.length; i++) {
    if (!ui.alive()) return { score: null };
    cur = rounds[i]; locked = false; firstTry = true;
    label = `${i + 1} из ${rounds.length}`;
    info.textContent = label;
    const play = playMode = earMode({ micOk: micOk(app), options: cur.options }) === 'play'; // играет ребёнок: карточки только показывают варианты
    opts.replaceChildren(...cur.options.map((v) => {
      const o = OPT[v];
      const st = o ? null : Number(v);
      const card = h('button', { class: `ear-opt ${o ? '' : 'ear-str'}${play ? ' ear-view' : ''}`, 'data-v': v, onclick: play ? null : () => answer(v) },
        h('div', { class: 'ear-icon' }, o ? o.icon : ANIMALS[st].emoji),
        h('div', { class: 'ear-label' }, o ? o.label : v));
      if (!o) card.style.setProperty('--c', stringColor(st));
      return card;
    }));
    const done = new Promise((r) => { resolveRound = r; });
    await new Promise((r) => ui.later(i === 0 ? 300 : 500, r));
    playRound(cur);
    armIdle();
    await done;
    stopIdle();
  }
  if (!ui.alive()) return { score: null };
  await ui.setNext();
  return { score: correct / rounds.length };
}
