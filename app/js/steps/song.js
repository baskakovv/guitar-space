// Шаг song: песня под оркестр. Дорожка нот, счёт, оркестр через synth+транспорт, микрофон размечает ноты сразу,
// в конце judgeSong → звёзды. Удобства: 🐾 ждущий режим, 🔁 повтор кусочка, метки «рано/вовремя/поздно», легенда пальцев.
import { h } from '../ui/screens.js';
import { createLane } from '../ui/visuals/lane.js';
import { createFingerLegend } from '../ui/visuals/finger-legend.js';
import { createTempoControl } from '../ui/tempo-ctl.js';
import { explain } from '../ui/explain.js';
import { createTransport } from '../audio/scheduler.js';
import { timeline, orchestra } from '../core/song.js';
import { judgeSong, WINDOW_MS } from '../core/judge.js';
import { baseTempo, startTempo } from '../core/tempo.js';
import { fingerTerm } from '../core/terms.js';
import { parseSF } from '../core/notes.js';
import { recordSong } from '../store/progress.js';
import { ensureMic, micOk, listen, voiceTalking, muteFor, micTime, createManual } from './mic-util.js';
import {
  classifyTiming, matchOnset, pitchOk, createWaitLogic, toggleLoopBar, loopPass, tempoAdvice,
  songFingers, defaultFinger, laneLabels, scheduleItems, formLength,
} from './song-logic.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DAD = 'Фёдор играет свою партию, а оркестр приложения играет остальное. 🐾 «Жду» останавливает дорожку на каждой ноте: удобно разучивать. 🔁 «Кусочек» крутит выбранные такты. Метки «рано / вовремя / поздно» тихие, без голоса.';

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const song = await app.content.song(step.song);
  const level = step.level ?? 'green';
  const repeats = step.repeats ?? 1;
  const listenOnly = Boolean(step.listenOnly);
  const settingsNow = () => app.progress.get().settings;
  const synth = app.audio.synth, ctx = app.audio.ctx;
  const nForm = formLength(song, level);
  const range = step.bars ? [step.bars[0], step.bars[1]] : [0, nForm - 1];
  const base = baseTempo(step, song, level);
  let tempo = startTempo(base, settingsNow());
  const full = timeline(song, level, { bars: step.bars });
  const fingerSpec = step.finger ?? defaultFinger(full.events);
  const used = [...new Set(songFingers(full.events, fingerSpec))];
  const labels = laneLabels(full.events);
  const rows = [...new Set(full.events.flatMap((e) => e.sf.map((sf) => parseSF(sf).string)))].sort((a, b) => a - b);
  const judging = micOk(app) && !listenOnly;

  ui.layout('wide');
  ui.pose('guitar');
  ui.showDadTip(step.dad ?? DAD);
  if (!listenOnly) ensureMic(app);

  // ---------- каркас ----------
  const root = h('div', { class: 'sg' });
  const legendHost = h('div', { class: 'sg-legend-fl' });
  const modeTag = h('div', { class: 'sg-mode' });
  const legendRow = h('div', { class: 'sg-legend' }, legendHost);
  const laneHost = h('div', { class: 'sg-lane' });
  const result = h('div', { class: 'sg-result', hidden: true });
  const laneSlot = h('div', { class: 'sg-lane-slot' });
  laneHost.append(h('div', { class: 'sg-lane-box' }, laneSlot, modeTag, result));
  const loopRow = h('div', { class: 'sg-loop', hidden: true }, h('span', { class: 'sg-loop-cap' }, 'Такты:'));
  const ctl = h('div', { class: 'sg-ctl' });
  root.append(...(settingsNow().fingerLegend !== false ? [legendRow] : []), laneHost, loopRow, ctl);
  stage.append(root);
  ui.onCancel(() => { teardown(); root.remove(); });

  const openExplain = (item) => (settingsNow().explainTaps === false ? Promise.resolve() : explain(item, { app }));
  const legend = settingsNow().fingerLegend !== false
    ? createFingerLegend(legendHost, { active: used, onExplain: settingsNow().explainTaps === false ? undefined : (key) => openExplain(fingerTerm(common, key)) })
    : null;

  // ---------- управление ----------
  let practice = 'song'; // song | wait | loop
  let loopSel = null;
  let running = false, stopReq = false;
  let playResolve = null;
  const tempoCtl = createTempoControl({ compact: true, tempo, onChange: (t) => { ui.say(t < tempo ? common.tempoSlow : common.tempoFast); tempo = t; } });
  const waitBtn = h('button', { class: 'btn btn-ghost sg-toggle', 'aria-pressed': 'false', 'aria-label': 'Жду', onclick: () => setPractice(practice === 'wait' ? 'song' : 'wait') }, '🐾', h('span', {}, 'Жду'));
  const loopBtn = h('button', { class: 'btn btn-ghost sg-toggle', 'aria-pressed': 'false', 'aria-label': 'Кусочек', onclick: () => setPractice(practice === 'loop' ? 'song' : 'loop') }, '🔁', h('span', {}, 'Кусочек'));
  const goBtn = h('button', { class: 'btn btn-gold sg-go', onclick: () => onGo() }, '▶ Играть');
  const manual = createManual({ label: 'Получилось ✓', onClick: () => manualHit() });
  ctl.append(tempoCtl.el, waitBtn, loopBtn, manual.el, goBtn);
  if (!micOk(app) && !listenOnly) { manual.show(); manual.note(true); }

  const bars = []; for (let i = range[0]; i <= range[1]; i++) bars.push(i);
  // выбор кусочка: toggleLoopBar работает с номерами внутри диапазона шага; loopSel хранится в номерах такта формы
  const barChips = bars.map((i, k) => h('button', {
    class: 'sg-chip', 'aria-label': `Такт ${song.pickup ? i : i + 1}`,
    onclick: () => {
      const nx = toggleLoopBar(loopSel ? [loopSel[0] - range[0], loopSel[1] - range[0]] : null, k, bars.length);
      loopSel = nx ? [nx[0] + range[0], nx[1] + range[0]] : null;
      paintLoop();
    },
  }, String(song.pickup ? i : i + 1)));
  loopRow.append(...barChips);
  function paintLoop() { barChips.forEach((b, k) => b.classList.toggle('in', Boolean(loopSel) && bars[k] >= loopSel[0] && bars[k] <= loopSel[1])); }

  function setPractice(m) {
    if (running) return;
    practice = m;
    waitBtn.classList.toggle('on', m === 'wait'); waitBtn.setAttribute('aria-pressed', String(m === 'wait'));
    loopBtn.classList.toggle('on', m === 'loop'); loopBtn.setAttribute('aria-pressed', String(m === 'loop'));
    loopRow.hidden = m !== 'loop';
    if (m === 'song') delete root.dataset.mode; else root.dataset.mode = m;
    modeTag.textContent = m === 'wait' ? '🐾 Жду тебя' : m === 'loop' ? '🔁 Кусочек' : '';
    if (m === 'wait') ui.say(common.song.wait);
    if (m === 'loop' && !loopSel) ui.say(common.song.loop);
  }
  function setRunning(on) {
    running = on;
    goBtn.textContent = on ? '■ Стоп' : '▶ Играть';
    goBtn.classList.toggle('btn-gold', !on); goBtn.classList.toggle('btn-ghost', on);
    waitBtn.disabled = on; loopBtn.disabled = on;
  }
  function onGo() {
    if (running) { stopReq = true; return; }
    playResolve?.('play');
  }

  // ---------- дорожка ----------
  let lane = null, cur = null; // cur — текущий прогон {kind, ...}
  function mountLane(tl, count) {
    lane?.destroy();
    lane = createLane(laneSlot, { events: tl.events, beatsPerBar: tl.beatsPerBar, countInBeats: tl.countInBeats, labels, totalBeats: tl.totalBeats, rows, tags: true, count });
    return lane;
  }
  let lastFinger;
  function paintFinger(f) {
    if (f === lastFinger) return;
    lastFinger = f;
    legend?.setActive(f ?? null); legend?.setPlaying(f ?? null);
  }
  function showStatic() { // покой: первая нота на линии «сейчас»
    mountLane(timeline(song, level, { bars: step.bars }), true);
    paintFinger(null);
  }

  // ---------- звук ----------
  const playItem = (it, when) => {
    const sec = (it.dur * 60) / tempo;
    if (it.kind === 'click') synth.click(when, it.accent);
    else if (it.kind === 'bell') synth.bell(it.midi, when, { gain: it.gain, dur: Math.max(0.5, sec) });
    else synth.pluck(it.midi, when, { gain: it.gain, dur: Math.min(1.8, Math.max(0.4, sec)) });
  };
  let transport = null, raf = 0;
  function teardown() { transport?.stop(); cancelAnimationFrame(raf); lane?.destroy(); legend?.destroy(); tempoCtl.destroy(); }

  // ---------- микрофон ----------
  listen(app, ui, 'onset', (ev) => {
    if (voiceTalking(app) || !cur || !(ev.freq > 0)) return;
    if (cur.kind === 'wait') return waitFeed(ev.freq);
    if (!cur.judged) return;
    const tMs = micTime(app, ev);
    cur.onsets.push({ tMs, freq: ev.freq });
    const m = matchOnset({ events: cur.events, used: cur.used, tMs, startMs: cur.startMs, msPerBeat: cur.msPerBeat });
    if (!m) return;
    cur.used.add(m.idx);
    const ok = pitchOk(ev.freq, cur.events[m.idx]);
    cur.lane.mark(m.idx, ok ? 'hit' : 'wrong');
    if (ok) cur.lane.tag(m.idx, classifyTiming(m.errMs));
  });

  // ---------- объяснение: стоим и потом начинаем прогон заново ----------
  let gate = null, gateRes = null;
  ui.onExplain({
    pause() { if (running && cur?.kind !== 'wait') { stopReq = true; gate = new Promise((r) => { gateRes = r; }); } },
    resume() { gateRes?.(); gate = null; gateRes = null; },
  });

  // ---------- прогон под оркестр ----------
  function scoredPass(opts, { judged }) {
    const tl = timeline(song, level, opts), orch = orchestra(song, level, opts);
    const ln = mountLane(tl, true);
    const msPerBeat = 60000 / tempo;
    const lead = 0.4;
    const items = scheduleItems({ orch, events: tl.events, kidPlays: listenOnly, double: Boolean(step.double) });
    transport = createTransport(ctx, { tempo });
    transport.start(items.map((it) => ({ beat: it.beat, play: (when) => playItem(it, when) })), lead);
    const startMs = performance.now() + lead * 1000;
    if (listenOnly) muteFor(app, tl.totalBeats * msPerBeat + lead * 1000 + 1500);
    const fing = songFingers(tl.events, fingerSpec);
    cur = { kind: 'song', lane: ln, events: tl.events, onsets: [], used: new Set(), startMs, msPerBeat, judged };
    const pass = cur;
    return new Promise((resolve) => {
      const end = (aborted) => {
        cancelAnimationFrame(raf); transport?.stop(); paintFinger(null);
        let verdict = null;
        if (!aborted && judged) {
          verdict = judgeSong(tl.events, pass.onsets, { msPerBeat, startMs, windowMs: WINDOW_MS, latencyMs: 0 });
          verdict.results.forEach((r, i) => { ln.mark(i, r); if (r === 'hit') ln.tag(i, classifyTiming(verdict.errors[i])); });
        }
        cur = null;
        resolve({ aborted, verdict });
      };
      const frame = () => {
        if (!ui.alive() || stopReq) return end(true);
        const b = (performance.now() - startMs) / msPerBeat;
        ln.update(b);
        const nxt = tl.events.findIndex((e) => e.beat >= b - 0.3);
        paintFinger(nxt >= 0 ? fing[nxt] : null);
        if (b >= tl.totalBeats + 0.6) return end(false);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    });
  }

  // ---------- ждущий режим ----------
  let waitDone = null, waitLogic = null, waitBeat = 0, glideRaf = 0;
  function glide(to) {
    cancelAnimationFrame(glideRaf);
    const from = waitBeat, t0 = performance.now();
    const stepFn = () => {
      const k = Math.min(1, (performance.now() - t0) / 280), e = 1 - (1 - k) ** 3;
      waitBeat = from + (to - from) * e;
      lane?.update(waitBeat);
      if (k < 1) glideRaf = requestAnimationFrame(stepFn);
    };
    glideRaf = requestAnimationFrame(stepFn);
  }
  function waitFinger() { const e = waitLogic.expected(); paintFinger(e ? cur.fing[cur.events.indexOf(e)] : null); }
  function waitFeed(freq) {
    const r = waitLogic.feed(freq);
    if (r.kind === 'ignored') return;
    waitApply(r);
  }
  function waitApply(r) {
    const i = r.idx;
    if (r.kind === 'hit') {
      lane.mark(i, 'hit');
      if (waitLogic.isDone()) { paintFinger(null); waitDone?.('done'); return; }
      glide(waitLogic.beat()); waitFinger();
    } else { lane.mark(i, 'wrong'); setTimeout(() => { if (cur?.kind === 'wait') lane?.mark(i, null); }, 600); }
  }
  function manualHit() {
    if (cur?.kind === 'wait' && !waitLogic.isDone()) waitApply({ kind: 'hit', idx: waitLogic.index() });
    else if (cur?.kind === 'wait') return;
  }
  async function waitPass(opts) {
    const tl = timeline(song, level, opts);
    mountLane(tl, false);
    waitLogic = createWaitLogic(tl.events);
    cur = { kind: 'wait', events: tl.events, fing: songFingers(tl.events, fingerSpec) };
    waitBeat = waitLogic.beat(); lane.update(waitBeat); lastFinger = undefined; waitFinger();
    const out = await new Promise((resolve) => {
      const iv = setInterval(() => { if (stopReq || !ui.alive()) { clearInterval(iv); resolve('stop'); } }, 120);
      ui.onCancel(() => clearInterval(iv));
      waitDone = (v) => { clearInterval(iv); resolve(v); };
    });
    cancelAnimationFrame(glideRaf); cur = null; paintFinger(null);
    return out;
  }

  // ---------- результат ----------
  function showResult(verdict, canNext) {
    const st = verdict.stars;
    result.replaceChildren(
      h('div', { class: 'sg-stars' }, ...[1, 2, 3].map((k) => h('span', { class: k <= st ? '' : 'off' }, '⭐'))),
      h('div', { class: 'sg-pct' }, `${Math.round(verdict.accuracy * 100)}%`),
      h('div', { class: 'sg-result-btns' },
        h('button', { class: 'btn btn-ghost', onclick: () => closeResult('again') }, '🔁 Ещё раз'),
        canNext ? h('button', { class: 'btn btn-gold', onclick: () => closeResult('next') }, 'Дальше ▶') : null));
    result.hidden = false;
    return new Promise((r) => { resultRes = r; });
  }
  let resultRes = null;
  function closeResult(v) { result.hidden = true; resultRes?.(v); resultRes = null; }
  ui.onCancel(() => resultRes?.('stop'));

  // ---------- сценарий ----------
  let finishRes; const finished = new Promise((r) => { finishRes = r; });
  let nextShown = false;
  const showNext = () => { if (nextShown) return; nextShown = true; ui.setNext().then(() => { stopReq = true; finishRes('next'); }); };
  let best = null, runs = 0;
  showStatic();
  await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };

  let action = 'play';
  while (ui.alive()) {
    if (action === 'finish') break;
    stopReq = false;
    setRunning(true);
    if (practice === 'song') {
      if (!result.hidden) closeResult('stop');
      const out = await scoredPass({ bars: step.bars, countInBars: 1 }, { judged: judging });
      setRunning(false);
      if (out.aborted) {
        if (gate) { await gate; action = 'play'; continue; }
        action = await waitAction(); continue;
      }
      runs++;
      let choice = 'next';
      if (out.verdict) {
        const v = out.verdict;
        if (best == null || v.accuracy > best) best = v.accuracy;
        app.progress.update((s) => recordSong(s, song.id, level, { accuracy: v.accuracy, tempo }));
        const adv = tempoAdvice({ accuracy: v.accuracy, tempo, base });
        const fin = runs >= repeats;
        const done = showResult(v, !fin);
        const lines = [pick(v.accuracy >= 0.6 ? common.praise : common.almost)];
        if (adv.line) lines.push(common[adv.line]);
        if (adv.action) { tempo = adv.tempo; tempoCtl.set(tempo); tempoCtl.hint(adv.action === 'slower'); }
        (async () => { for (const l of lines) await ui.say(l, v.accuracy >= 0.6 ? 'celebrate' : 'oops'); })();
        if (fin) showNext();
        choice = await Promise.race([done, finished]);
      } else if (runs >= repeats) showNext();
      if (choice === 'again') { runs = Math.max(0, runs - 1); action = 'play'; continue; }
      if (choice === 'stop' || !ui.alive()) break;
      if (runs >= repeats) { action = await waitAction(); continue; }
      action = 'play';
    } else if (practice === 'wait') {
      const out = await waitPass({ bars: step.bars, countInBars: 1 });
      setRunning(false);
      if (out === 'done') { await ui.say(common.song.waitDone, 'celebrate'); }
      action = await waitAction();
    } else {
      if (!loopSel) { setRunning(false); ui.say(common.song.loop); action = await waitAction(); continue; }
      for (let k = 0; ui.alive() && !stopReq; k++) {
        const out = await scoredPass(loopPass(k, loopSel, song), { judged: judging });
        if (out.aborted) break;
        await new Promise((r) => ui.later(500, r));
      }
      setRunning(false);
      if (gate) { await gate; action = 'play'; continue; }
      action = await waitAction();
    }
  }
  if (!ui.alive()) return { score: null };
  teardownAudio();
  return { score: best };

  function teardownAudio() { transport?.stop(); cancelAnimationFrame(raf); }
  function waitAction() {
    paintFinger(null);
    return Promise.race([new Promise((r) => { playResolve = r; }), finished]).then((v) => { playResolve = null; return v === 'next' ? 'finish' : v; });
  }
}
