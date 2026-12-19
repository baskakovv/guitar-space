// Шаг echo: Аккордий хлопает/играет образец (подпрыгивающие кружки), Фёдор повторяет хлопками, на струне или касаниями.
import { h } from '../ui/screens.js';
import { OPEN_STRINGS } from '../core/notes.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { patternToBeats, judgeEcho, rhythmTolerances } from './echo-logic.js';
import { startTempo } from '../core/tempo.js';
import { stringFromOnset, openMidis, ensureMic, micOk, listen, voiceTalking, muteFor, micTime, createManual } from './mic-util.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];

/** Разбор образца для рисования: [{beat, len, kind:'ta'|'ti'|'long'|'rest'}]. */
function cells(pattern) {
  const out = [];
  let beat = 0;
  for (const t of pattern.trim().split(/\s+/)) {
    if (t === 'ta') out.push({ beat, len: 1, kind: 'ta' });
    else if (t === 'ti-ti') { out.push({ beat, len: 0.5, kind: 'ti' }, { beat: beat + 0.5, len: 0.5, kind: 'ti' }); }
    else if (t === 'ta-a') out.push({ beat, len: 2, kind: 'long' });
    else out.push({ beat, len: 1, kind: 'rest' });
    beat += t === 'ta-a' ? 2 : 1;
  }
  return out;
}
function row(cs, total, cls) {
  const el = h('div', { class: `echo-row ${cls}` });
  const nodes = cs.map((c) => {
    const n = h('div', { class: `echo-dot k-${c.kind}` }, c.kind === 'rest' ? 'ш' : '');
    n.style.left = `${(c.beat / total) * 100}%`;
    n.style.width = `${(c.len / total) * 100}%`;
    el.append(n);
    return n;
  });
  return { el, nodes };
}

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const L = common.echoLines;
  const isString = step.input === 'string';
  ui.layout('wide');
  ui.pose('guitar');
  ui.showDadTip(isString
    ? `Эхо на струне: Аккордий играет ритм на ${step.string}-й струне, Фёдор повторяет. Темп можно сделать медленнее кнопкой с черепашкой.`
    : 'Эхо: Аккордий хлопает ритм, Фёдор повторяет хлопками (или нажимает на большую кнопку). Темп можно сделать медленнее.');
  ensureMic(app);

  let titleText = '';
  const sampleBox = h('div', { class: 'echo-box echo-sample' }, h('div', { class: 'echo-who' }, '😺 Аккордий'));
  const youBox = h('div', { class: 'echo-box echo-you' }, h('div', { class: 'echo-who' }, '🧒 Ты'));
  const pad = h('button', { class: 'echo-pad' }, isString ? '🎸 Играй или жми' : '👏 Хлопай или жми');
  let tempo = startTempo(step.tempo, app.progress.get().settings);
  const tempoCtl = createTempoControl({ tempo, onChange: (t) => { tempo = t; } });
  let manualHit = false;
  let pending = null; // collect()
  const manual = createManual({ app, ui, onClick: () => { if (phase !== 'you' || !pending) return; manualHit = true; pending.finish(); } });
  const bar = h('div', { class: 'pl-ctl echo-ctl' }, tempoCtl.el, manual.el);
  ui.hotkeys?.bind({ slower: tempoCtl.down, faster: tempoCtl.up });
  stage.append(h('div', { class: 'pl-host echo-host' }, sampleBox, youBox, pad), bar);
  if (!micOk(app)) { manual.show(); manual.note(true); }

  const mpb = () => 60000 / tempo;
  let phase = 'wait', micUsed = false;

  function tap(t = performance.now()) { if (phase === 'you') pending?.push(t); }
  const flash = () => { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 120); };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); flash(); tap(e.timeStamp > 0 ? e.timeStamp : performance.now()); });
  // Пробел на клавиатуре — тот же стук; пока Аккордий играет образец, Пробел глотается (не «Стоп»)
  ui.hotkeys?.bind({ tap: (t) => { if (phase === 'wait') return false; if (phase === 'you') { flash(); tap(t); } return true; } });
  listen(app, ui, 'onset', (ev) => {
    if (phase !== 'you' || voiceTalking(app)) return;
    if (isString && stringFromOnset(ev) !== step.string) return;
    micUsed = true;
    pending?.push(micTime(app, ev));
  }, isString ? () => openMidis([step.string]) : null);

  async function playSample(pattern, cs, nodes, total) {
    phase = 'sample';
    app.audio?.synth?.cancel?.();
    muteFor(app, 400 + total * mpb() + 1000); // хвост образца не должен попасть в микрофон, даже если шаг прервут
    const spb = 60 / tempo;
    const t0 = app.audio.ctx.currentTime + 0.4;
    for (const o of patternToBeats(pattern).onsets) {
      if (isString) app.audio.synth.pluck(OPEN_STRINGS[step.string - 1].midi, t0 + o * spb, { dur: 0.8 });
      else app.audio.synth.clap(t0 + o * spb);
    }
    await new Promise((r) => ui.later(400, r));
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      ui.later(c.beat * mpb(), () => { if (c.kind !== 'rest') { nodes[i].classList.remove('bounce'); void nodes[i].offsetWidth; nodes[i].classList.add('bounce'); } });
    }
    await new Promise((r) => ui.later(total * mpb() + 300, r));
    phase = 'wait';
  }

  /** Ждём повтор: onset-ы собираются, пока не наберётся нужное число или не пройдёт окно. */
  function collect(expectedCount, total, you) {
    return new Promise((resolve) => {
      const ons = [];
      manualHit = false;
      let timer = 0, grace = 0, idleT = 0;
      const finish = () => { clearTimeout(timer); clearTimeout(grace); clearTimeout(idleT); pending = null; resolve(ons); };
      const arm = () => { idleT = setTimeout(() => { if (!micOk(app)) manual.show(); ui.idleHint(); }, 14000); };
      arm();
      // объяснение открыто: все таймеры окна стоят; «Понятно» — собранное сбрасываем и ждём повтор заново
      ui.onExplain({
        pause() { clearTimeout(timer); clearTimeout(grace); clearTimeout(idleT); },
        resume() { if (!pending) return; ons.length = 0; you.el.querySelectorAll?.('.you-dot').forEach((d) => d.remove()); arm(); },
      });
      ui.onCancel(() => { clearTimeout(timer); clearTimeout(grace); clearTimeout(idleT); });
      pending = {
        finish,
        push(t) {
          clearTimeout(idleT);
          ons.push(t);
          const rel = (t - ons[0]) / mpb();
          const d = h('div', { class: 'echo-dot k-ta you-dot' });
          d.style.left = `${Math.min(97, (rel / total) * 100)}%`;
          d.style.width = `${(1 / total) * 100}%`;
          you.el.append(d);
          if (ons.length === 1) timer = setTimeout(finish, (total + 1.5) * mpb());
          if (ons.length >= expectedCount) { clearTimeout(grace); grace = setTimeout(finish, Math.max(350, mpb() * 0.6)); }
        },
      };
    });
  }

  let okCount = 0;
  await ui.say(step.prompt);
  for (let p = 0; p < step.patterns.length; p++) {
    if (!ui.alive()) return { score: null };
    const pattern = step.patterns[p];
    const { onsets, totalBeats } = patternToBeats(pattern);
    const cs = cells(pattern);
    let solved = false;
    for (let attempt = 1; attempt <= 2 && !solved; attempt++) {
      titleText = `Эхо ${p + 1} из ${step.patterns.length}${attempt === 2 ? ' · ещё раз' : ''}`;
      const sample = row(cs, totalBeats, 'echo-sample-row');
      const you = row([], totalBeats, 'echo-you-row');
      sampleBox.replaceChildren(h('div', { class: 'echo-who' }, '😺 Аккордий ', h('span', { class: 'echo-n' }, titleText)), sample.el);
      youBox.replaceChildren(h('div', { class: 'echo-who' }, '🧒 Ты'), you.el);
      youBox.classList.remove('good', 'bad');
      if (attempt === 1 && p === 0) ui.say(L.listen);
      ui.cue?.('listen', { big: false });
      await playSample(pattern, cs, sample.nodes, totalBeats);
      if (!ui.alive()) return { score: null };
      ui.cue?.(isString ? 'guitar' : 'clap', { big: p === 0 && attempt === 1 });
      await ui.say(L.turn, 'guitar'); // окно ребёнка открываем, когда Аккордий договорил: иначе первые хлопки теряются
      if (!ui.alive()) return { score: null };
      phase = 'you';
      const ons = await collect(onsets.length, totalBeats, you);
      phase = 'wait';
      if (!ui.alive()) return { score: null };
      const r = manualHit ? { ok: true } : judgeEcho(onsets, ons, mpb(), rhythmTolerances(app.progress.get().settings).echo);
      manualHit = false;
      if (r.ok) {
        solved = true; okCount++;
        youBox.classList.add('good');
        app.audio.synth.chime('success');
        await ui.say(L.yes, 'celebrate');
      } else {
        youBox.classList.add('bad');
        if (attempt === 1) await ui.say(L.again, 'think');
        else await ui.say(pick(common.retry), 'think');
      }
    }
  }
  manual.hide();
  if (!ui.alive()) return { score: null };
  await ui.say(pick(common.praise), 'celebrate');
  await ui.setNext();
  return { score: !micUsed && !micOk(app) ? null : okCount / step.patterns.length };
}
