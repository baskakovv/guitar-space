// Шаг rhythm, «Ритм-поезд»: один и тот же рисунок ребёнок слушает, хлопает, стучит пальцем и играет на струне.
// Крупный знак сверху говорит, что делать сейчас. Оценка — core/rhythm.js.
import { h } from '../ui/screens.js';
import { OPEN_STRINGS } from '../core/notes.js';
import { parseRhythm, judgeRhythm, judgeTaps } from '../core/rhythm.js';
import { startTempo } from '../core/tempo.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { createTrain } from '../ui/rhythm-train.js';
import { rhythmTolerances } from './echo-logic.js';
import { createRoundGate } from './pulse-logic.js';
import { countInSchedule } from './song-logic.js';
import { countIn } from '../core/perform.js';
import { createCountStrip } from '../ui/count-strip.js';
import { stringFromOnset, openMidis, ensureMic, micOk, listen, voiceTalking, muteFor, micTime, createManual } from './mic-util.js';

const START_MS = 300;  // запас до первого щелчка
const GOOD = 0.6;      // ниже — предлагаем ещё одну попытку
const ABORT = Symbol('abort');
const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const WAYS = { listen: ['👂', 'Слушай'], clap: ['👏', 'Хлопай'], tap: ['👆', 'Стучи'], string: ['🎸', 'Играй'], any: ['🎵', 'Играй, хлопай или стучи'] };

export async function run(stage, step, app, ui) {
  const common = app.content.common, L = common.rhythmLines;
  const { meter = 4, string = 1, rounds = 1, strict = false, quick = false } = step; // strict — допуск как у взрослых; quick — ход дуэли: одна попытка, без объяснений
  const parsed = parseRhythm(step.pattern, { meter });
  const total = parsed.totalBeats * rounds, perRound = parsed.onsets.length;
  const onsets = Array.from({ length: rounds }, (_, r) => parsed.onsets.map((b) => b + r * parsed.totalBeats)).flat();
  ui.layout('wide'); ui.pose('guitar');
  ui.showDadTip('Ритм-поезд: один вагон — один счёт. Считайте вслух «раз, два, три, четыре» и показывайте на вагон. Долгая нота едет сразу в нескольких вагонах. Не выходит ровно — сделайте темп медленнее черепашкой.');
  ensureMic(app);

  let tempo = startTempo(step.tempo, app.progress.get().settings);
  const gate = createRoundGate();
  const hush = () => { app.audio?.synth?.cancel?.(); app.voice?.cancelScheduled?.(); };
  const tempoCtl = createTempoControl({ tempo, onChange: (t) => { tempo = t; if (phase !== 'wait') { gate.begin(); hush(); } } }); // новый темп — круг заново
  ui.hotkeys?.bind({ slower: tempoCtl.down, faster: tempoCtl.up });

  const train = createTrain(parsed);
  const chips = step.ways.map((w) => h('div', { class: 'rt-way', 'data-way': w }, h('span', { class: 'rt-way-ico' }, WAYS[w][0]), h('span', {}, w === 'string' ? `${WAYS[w][1]}: ${string}-я струна` : WAYS[w][1])));
  const pad = h('button', { class: 'rt-pad', hidden: true }, '👆 Стучи'); // подсказка; стучать можно по всему полю с поездом
  const track = h('div', { class: 'rt-track' }, train.el);
  let release = null; // ждём «Получилось ✓»
  const manual = createManual({ app, ui, onClick: () => release?.() });
  const host = h('div', { class: 'pl-host rt-host' }, h('div', { class: 'rt-ways' }, ...chips), track, pad);
  // ошибся посреди круга — сразу этот же круг с отсчёта: без реплик, попытка не тратится (как при смене темпа)
  const restartBtn = h('button', { class: 'btn btn-ghost rt-restart', hidden: true, onclick: () => { if (phase !== 'wait') { gate.begin(); hush(); } } }, '⟲ Заново');
  stage.append(host, h('div', { class: 'pl-ctl' }, tempoCtl.el, restartBtn, manual.el));
  app.voice?.preload?.(Object.values(common.countIn ?? {}));

  let phase = 'wait', way = null, t0 = 0, mpb = 1000, hits = [], strip = null;
  let src = null; // «как удобно»: чем начал круг (mic | screen) — тем и играет до конца круга, стук по планшету не засчитается дважды
  // во время круга внизу только «⟲ Заново»: темп не лежит под рукой, которая стучит; body[data-run] — общий признак «идёт игра» (пальчик-подсказка молчит)
  const setPhase = (p) => {
    phase = p; host.dataset.phase = p; restartBtn.hidden = p === 'wait'; tempoCtl.el.hidden = p !== 'wait';
    if (p === 'wait') delete document.body.dataset.run; else document.body.dataset.run = '1';
  };
  setPhase('wait');
  const tol = () => rhythmTolerances(strict ? { rhythmStrict: true } : app.progress.get().settings).pulse;
  const screen = () => way === 'tap' || (way === 'any' && src === 'screen');
  const judge = () => (screen() ? judgeTaps : judgeRhythm)(onsets, hits, mpb, { startMs: t0, tol: tol() }); // экран: его запаздывание подстраивается само
  const paint = (r, final) => {
    const now = (performance.now() - t0) / mpb, lap = Math.min(rounds - 1, Math.max(0, Math.floor(now / parsed.totalBeats)));
    r.notes.forEach((n, i) => { if (Math.floor(i / perRound) === lap && (final || n.state !== 'miss')) train.mark(i % perRound, n.state); });
    for (const b of r.extraAt ?? []) if (Math.floor(b / parsed.totalBeats) === lap) train.extra(b - lap * parsed.totalBeats); // лишний удар — красный крестик
  };
  function hit(t) {
    if (phase !== 'play') return;
    hits.push(t); paint(judge(), false);
  }
  // стучать можно по всему полю с поездом, а не только по кнопке: с гитарой в руках в маленькую кнопку не попасть.
  // Время — самого касания (e.timeStamp), а не когда браузер дошёл до обработчика.
  function screenTap(t) {
    if (way === 'any') { if (phase !== 'play' || src === 'mic') return; src = 'screen'; } // источник круга выбирается только игрой, не счётом
    pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 110);
    hit(t);
  }
  host.addEventListener('pointerdown', (e) => {
    if (way !== 'tap' && way !== 'any') return;
    e.preventDefault(); screenTap(e.timeStamp > 0 ? e.timeStamp : performance.now());
  });
  // Пробел на клавиатуре — тот же стук. Во время счёта и игры Пробел наш (не «Стоп»), иначе — обычные клавиши.
  ui.hotkeys?.bind({ tap: (t) => {
    if ((way !== 'tap' && way !== 'any') || (phase !== 'count' && phase !== 'play')) return false;
    screenTap(t);
    return true;
  } });
  listen(app, ui, 'onset', (ev) => {
    if (voiceTalking(app)) return;
    // «как удобно»: хлопок (без высоты) или открытая струна; голос со своей высотой — не удар. Источник фиксируется только в игре.
    if (way === 'any') { if (phase !== 'play' || src === 'screen' || (ev.freq > 0 && stringFromOnset(ev) == null)) return; src = 'mic'; return hit(micTime(app, ev)); }
    if (way === 'clap' || (way === 'string' && stringFromOnset(ev) === string)) hit(micTime(app, ev));
  }, () => (way === 'string' ? openMidis([string]) : null));
  ui.onCancel(() => { setPhase('wait'); hush(); strip?.destroy(); });
  ui.onExplain({ pause() { gate.pause(); setPhase('wait'); hush(); }, resume() { gate.resume(); } });

  /** Ждём момент по часам, а не суммой пауз: таймеры опаздывают, и к концу поезд бы отстал. → false, если круг оборвали. */
  async function reach(tMs, my) {
    while (ui.alive() && gate.alive(my)) { const left = tMs - performance.now(); if (left <= 1) return true; await new Promise((r) => ui.later(Math.min(left, 120), r)); }
    return false;
  }

  /** Один круг: вступление и рисунок. mine — играет ребёнок (его оцениваем). */
  async function round() {
    const my = gate.begin();
    mpb = 60000 / tempo; hits = []; src = null; train.reset(); train.at(-1);
    // отсчёт: два такта (2/4 — четыре), в «Слушай» хватает одного — играть пока не нужно
    const bars = way === 'listen' ? 1 : countIn(meter).bars, n = bars * meter;
    const wait0 = START_MS + n * mpb;
    t0 = performance.now() + wait0; const audio0 = app.audio.ctx.currentTime + wait0 / 1000, spb = mpb / 1000;
    const mic = micOk(app) && (way === 'clap' || way === 'string' || way === 'any');
    const words = countInSchedule(meter, common.countIn);
    for (let i = 0; i < n; i++) { app.audio.synth.click(audio0 + (i - n) * spb, i % meter === 0); if (way !== 'listen') app.voice?.scheduleAt?.(words[i % words.length]?.line, audio0 + (i - n) * spb); }
    // дальше щёлкаем, только если микрофон не слушает: иначе щелчки засчитаются за игру
    if (!mic) for (let b = 0; b < total; b++) app.audio.synth.click(audio0 + b * spb, b % meter === 0);
    if (way === 'listen') for (const b of onsets) { if (step.ways.includes('string')) app.audio.synth.pluck(OPEN_STRINGS[string - 1].midi, audio0 + b * spb, { dur: 0.8 }); else app.audio.synth.clap(audio0 + b * spb); }
    // микрофон просыпается чуть раньше первой доли: удар «с опережением» должен дойти
    muteFor(app, way === 'listen' ? wait0 + total * mpb + 600 : Math.max(0, wait0 - 0.45 * mpb));
    setPhase('count');
    strip?.destroy(); strip = createCountStrip({ beatsPerBar: meter, bars }); track.append(strip.el); strip.at(-1);
    for (let k = 0; k < n * 2; k++) { if (!await reach(t0 - (n - k / 2) * mpb, my)) return ABORT; strip.at(k / 2); }
    if (!await reach(t0 - tol() * mpb, my)) return ABORT;
    host.dataset.t0 = String(t0); host.dataset.way = way; setPhase('play');
    for (let b = 0; b < total; b += 0.5) {
      if (!await reach(t0 + b * mpb, my)) return ABORT;
      if (b === 0) strip?.at(n);
      if (b > 0 && b % parsed.totalBeats === 0) train.reset();
      train.at(b % parsed.totalBeats);
    }
    if (!await reach(t0 + total * mpb, my)) return ABORT;
    const r = judge(); paint(r, way !== 'listen'); train.at(-1); setPhase('wait');
    return r;
  }
  /** Круг с повтором после паузы или нового темпа: попытка не тратится. */
  async function attempt() {
    for (;;) { const r = await round(); if (r !== ABORT) return r; if (!ui.alive()) return null; setPhase('wait'); await gate.whenResumed(); if (!ui.alive()) return null; }
  }
  // колотить без разбора не помогает: каждый лишний удар внутри игры уже снижает точность (judgeRhythm)
  const scoreOf = (r) => (hits.length === 0 ? null : r.accuracy);

  const scores = [];
  await ui.say(step.prompt);
  for (const w of step.ways) {
    if (!ui.alive()) return { score: null };
    way = w; chips.forEach((c) => c.classList.toggle('on', c.getAttribute('data-way') === w)); pad.hidden = w !== 'tap' && w !== 'any'; manual.hide();
    const screenOnly = w === 'any' && !micOk(app); // без микрофона засчитывается только экран — так и говорим
    if (w === 'any') chips.find((c) => c.getAttribute('data-way') === 'any')?.children?.[1]?.replaceChildren?.(screenOnly ? 'Стучи по экрану' : WAYS.any[1]);
    ui.cue?.(w === 'string' ? 'guitar' : w === 'any' ? (screenOnly ? 'tap' : 'clap') : w);
    if (!quick) await ui.say(L[w], w === 'listen' ? 'explain' : 'guitar');
    if (!ui.alive()) return { score: null };
    const r = await attempt();
    if (!r) return { score: null };
    if (w === 'listen') continue;
    if (w !== 'tap' && w !== 'any' && !micOk(app)) { // проверить некому: верим ребёнку (в «как удобно» без микрофона остаётся экран)
      manual.show(); manual.note(true);
      await new Promise((res) => { release = res; ui.onCancel(res); }); release = null; manual.hide();
      continue;
    }
    let best = scoreOf(r);
    if (!quick && (best ?? 0) < GOOD) {
      await ui.say(L.again, 'think');
      if (!ui.alive()) return { score: null };
      const r2 = await attempt();
      if (!r2) return { score: null };
      const s2 = scoreOf(r2); if (s2 !== null) best = Math.max(best ?? 0, s2);
    }
    if (best !== null) { scores.push(best); if (best >= GOOD) app.audio.synth.chime('success'); }
  }
  if (!ui.alive()) return { score: null };
  const score = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  if (quick) { /* итог скажет дуэль */ } else if (score !== null && score >= 0.85) await ui.say(L.good, 'celebrate'); else await ui.say(pick(common[score !== null && score < GOOD ? 'almost' : 'praise']), 'celebrate');
  if (!ui.alive()) return { score: null };
  await ui.setNext();
  return { score };
}
