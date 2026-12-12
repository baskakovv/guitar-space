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
import { ensureMic, micOk, listen, voiceTalking, muteFor, shortenMute, micTime, createManual } from './mic-util.js';
import {
  classifyTiming, matchOnset, pitchOk, createWaitLogic, toggleLoopBar, loopPass, tempoAdvice,
  songFingers, defaultFinger, SONG_LABELS, scheduleItems, formLength,
  dropLeaks, leakItems, isScorableOnset, firstBarNo, isFullSong, defaultTogether, applySongResult, noStarsPlan, afterWaitPass,
} from './song-logic.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DAD = 'Фёдор играет свою партию, а оркестр приложения играет остальное. «Вместе»: приложение подыгрывает его строку колокольчиком, без оценки. «Сам»: оценка и звёзды. 🐾 «Жду» останавливает дорожку на каждой ноте. 🔁 «Кусочек» крутит выбранные такты. Метки «рано / вовремя / поздно» тихие.';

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
  // совет по темпу считается от папиного стартового темпа (настройка «Всё помедленнее»), а не от «чистого» base
  const base = startTempo(baseTempo(step, song, level), settingsNow());
  let tempo = base;
  const fullSong = isFullSong(song, level, step.bars);
  const full = timeline(song, level, { bars: step.bars });
  const fingerSpec = step.finger ?? defaultFinger(full.events);
  const used = [...new Set(songFingers(full.events, fingerSpec))];
  const labels = SONG_LABELS;
  const canJudge = () => micOk(app) && !listenOnly;
  let together = !listenOnly && defaultTogether({ record: app.progress.get().songs?.[song.id]?.[level], double: step.double });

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
  let nextShown = false; // «Дальше» урока на экране (стоит в правом нижнем углу, на месте «Играть»)
  let loopSel = null;
  let running = false, stopReq = false;
  let playResolve = null;
  const tempoCtl = createTempoControl({ compact: true, tempo, onChange: (t) => { ui.say(t < tempo ? common.tempoSlow : common.tempoFast); tempo = t; } });
  const waitBtn = h('button', { class: 'btn btn-ghost sg-toggle', 'aria-pressed': 'false', 'aria-label': 'Жду', onclick: () => setPractice(practice === 'wait' ? 'song' : 'wait') }, '🐾', h('span', {}, 'Жду'));
  const loopBtn = h('button', { class: 'btn btn-ghost sg-toggle', 'aria-pressed': 'false', 'aria-label': 'Кусочек', onclick: () => setPractice(practice === 'loop' ? 'song' : 'loop') }, '🔁', h('span', {}, 'Кусочек'));
  const modeBtn = h('button', { class: 'btn btn-ghost sg-mode-btn', hidden: listenOnly, onclick: () => setTogether(!together) });
  const goBtn = h('button', { class: 'btn btn-gold sg-go', onclick: () => onGo() }, '▶ Играть');
  const manual = createManual({ label: 'Получилось ✓', onClick: () => manualHit() });
  ctl.append(tempoCtl.el, modeBtn, waitBtn, loopBtn, manual.el, goBtn);
  // горячие клавиши и педаль: тот же обработчик, что у кнопки; пока идёт прогон, режимы и темп заблокированы (кнопки disabled), и клавиши молчат
  ui.hotkeys?.bind({
    main: goBtn, slower: tempoCtl.down, faster: tempoCtl.up, loop: loopBtn, wait: waitBtn, mode: modeBtn,
    // R/PageUp: пока ждём «Играть» — сыграть, иначе шаг заново (базовый «Ещё раз»); итог перекрывает это своим слоем
    again: () => { if (playResolve && result.hidden) { onGo(); return true; } return false; },
  });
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
  function setTogether(on) {
    if (running || !result.hidden) return;
    together = Boolean(on) && !listenOnly;
    modeBtn.replaceChildren(h('span', {}, together ? '🔔' : '🎸'), h('span', {}, together ? 'Вместе' : 'Сам'));
    modeBtn.setAttribute('aria-label', together ? 'Вместе: приложение подыгрывает' : 'Сам: оценка и звёзды');
    modeBtn.classList.toggle('on', together);
  }
  setTogether(together);
  // пока идёт прогон или открыт итог, режимы и темп не меняются
  function refreshCtl() {
    const overlay = !result.hidden;
    waitBtn.disabled = loopBtn.disabled = modeBtn.disabled = running || overlay;
    tempoCtl.setDisabled(running);
    // под итогом кнопки внизу прячем: они закрыты карточкой или выключены, а слова на них мешают «Дальше»
    // «Дальше» урока занимает правый нижний угол: «Играть» уступает ему место, а во время прогона уступают переключатели (они выключены)
    const tight = overlay || (nextShown && running);
    for (const b of [waitBtn, loopBtn]) b.hidden = tight;
    modeBtn.hidden = tight || listenOnly;
    goBtn.hidden = overlay || (nextShown && !running);
    ctl.classList.toggle('has-result', overlay);
    ctl.classList.toggle('has-next', nextShown && !overlay);
    goBtn.textContent = running ? '■ Стоп' : '▶ Играть';
    goBtn.classList.toggle('btn-gold', !running); goBtn.classList.toggle('btn-ghost', running);
  }
  function setRunning(on) { running = on; refreshCtl(); }
  function onGo() {
    if (running) { stopReq = true; return; }
    if (!result.hidden) { closeResult('again'); return; } // «Играть» при открытом итоге = ещё раз
    playResolve?.('play');
  }

  // ---------- дорожка ----------
  let lane = null, cur = null; // cur — текущий прогон {kind, ...}
  function mountLane(tl, count, bars) {
    lane?.destroy();
    lane = createLane(laneSlot, { events: tl.events, beatsPerBar: tl.beatsPerBar, countInBeats: tl.countInBeats, labels, finger: fingerSpec, totalBeats: tl.totalBeats, tags: true, count, firstBarNo: firstBarNo(song, bars) });
    return lane;
  }
  let lastFinger;
  function paintFinger(f) {
    if (f === lastFinger) return;
    lastFinger = f;
    legend?.setActive(f ?? null); legend?.setPlaying(f ?? null);
  }
  function showStatic() { // покой: первая нота на линии «сейчас»
    mountLane(timeline(song, level, { bars: step.bars }), true, step.bars);
    paintFinger(null);
  }

  // ---------- звук ----------
  let passTempo = tempo; // темп текущего прогона: фиксируем в начале, им же считаем итог и рекорд
  const playItem = (it, when) => {
    const sec = (it.dur * 60) / passTempo;
    if (it.kind === 'click') synth.click(when, it.accent);
    else if (it.kind === 'bell') synth.bell(it.midi, when, { gain: it.gain, dur: Math.max(0.5, sec) });
    else synth.pluck(it.midi, when, { gain: it.gain, dur: Math.min(1.8, Math.max(0.4, sec)) });
  };
  let transport = null, raf = 0, waitIv = 0, glideRaf = 0;
  function teardown() { if (listenOnly) shortenMute(app, 1000); delete document.body.dataset.run; transport?.stop(); cancelAnimationFrame(raf); cancelAnimationFrame(glideRaf); clearInterval(waitIv); lane?.destroy(); legend?.destroy(); tempoCtl.destroy(); }

  // ---------- микрофон ----------
  listen(app, ui, 'onset', (ev) => {
    if (voiceTalking(app) || !cur || !isScorableOnset(ev)) return;
    if (cur.kind === 'wait') return waitFeed(ev.freq);
    if (!cur.judged) return;
    const o = { tMs: micTime(app, ev), freq: ev.freq };
    if (!dropLeaks([o], cur.leaks, cur.expected).length) return; // это оркестр или колокольчик, а не гитара ребёнка
    cur.onsets.push(o);
    const m = matchOnset({ events: cur.events, used: cur.used, tMs: o.tMs, startMs: cur.startMs, msPerBeat: cur.msPerBeat });
    if (!m) return;
    cur.used.add(m.idx);
    const ok = pitchOk(o.freq, cur.events[m.idx]);
    cur.lane.mark(m.idx, ok ? 'hit' : 'wrong');
    if (ok) cur.lane.tag(m.idx, classifyTiming(m.errMs));
  });

  // ---------- объяснение: прогон останавливается, после «Понятно» ждём «Играть» ----------
  let gate = null, gateRes = null;
  ui.onExplain({
    pause() { if (running && cur?.kind !== 'wait') { stopReq = true; gate = new Promise((r) => { gateRes = r; }); } },
    resume() { gateRes?.(); gate = null; gateRes = null; },
  });

  // ---------- прогон под оркестр ----------
  // double — колокольчик на октаву выше поверх партии ребёнка («Вместе»); judged — размечать атаки микрофона
  function scoredPass(opts, { judged, double }) {
    const tl = timeline(song, level, opts), orch = orchestra(song, level, opts);
    const ln = mountLane(tl, true, opts.bars);
    passTempo = tempo;
    app.voice?.stop?.(); // реплики итога и совета не накладываются на счёт нового прогона
    const msPerBeat = 60000 / passTempo;
    const lead = 0.4;
    // «Сам»: приложение молчит, слышен только тихий метроном (если папа не включил «Оркестр в режиме «Сам»»)
    const silent = !listenOnly && !double && !settingsNow().orchestraSolo;
    const items = scheduleItems({ orch, events: tl.events, kidPlays: listenOnly, double: Boolean(double), silent });
    transport = createTransport(ctx, { tempo: passTempo });
    transport.start(items.map((it) => ({ beat: it.beat, play: (when) => playItem(it, when) })), lead);
    const startMs = performance.now() + lead * 1000;
    if (listenOnly) muteFor(app, tl.totalBeats * msPerBeat + lead * 1000 + 1500);
    document.body.dataset.run = '1'; // активный прогон: реплика остаётся в центре и короткой
    app.akkordiy?.clear?.(); // во время прогона реплика не закрывает дорожку
    const fing = songFingers(tl.events, fingerSpec);
    const leaks = leakItems(items, startMs, msPerBeat);
    const expected = tl.events.map((e) => ({ tSec: (startMs + e.beat * msPerBeat) / 1000, midis: e.midis }));
    cur = { kind: 'song', lane: ln, events: tl.events, onsets: [], used: new Set(), startMs, msPerBeat, judged, leaks, expected };
    const pass = cur;
    return new Promise((resolve) => {
      const end = (aborted) => {
        cancelAnimationFrame(raf); transport?.stop(); paintFinger(null); delete document.body.dataset.run;
        if (listenOnly) shortenMute(app, 1000); // оркестр замолчал: микрофон оживает через секунду, а не через конец песни
        let verdict = null;
        if (!aborted && judged) {
          verdict = judgeSong(tl.events, dropLeaks(pass.onsets, leaks, expected), { msPerBeat, startMs, windowMs: WINDOW_MS, latencyMs: 0 });
          verdict.results.forEach((r, i) => { ln.mark(i, r); if (r !== 'hit') ln.tag(i, null); });
        }
        cur = null;
        resolve({ aborted, verdict, tempo: passTempo });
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
  let waitDone = null, waitLogic = null, waitBeat = 0;
  ui.onCancel(() => clearInterval(waitIv));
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
    if (r.kind !== 'ignored') waitApply(r);
  }
  function waitApply(r) {
    const i = r.idx;
    if (r.kind === 'hit') {
      lane.mark(i, 'hit');
      if (waitLogic.isDone()) { paintFinger(null); waitDone?.('done'); return; }
      glide(waitLogic.beat()); waitFinger();
    } else {
      lane.mark(i, 'wrong');
      // «неверно» гасим, только пока нота так и не сыграна (иначе сотрём настоящее попадание)
      setTimeout(() => { if (cur?.kind === 'wait' && waitLogic.index() === i && !waitLogic.isHit(i)) lane?.mark(i, null); }, 600);
    }
  }
  function manualHit() {
    if (cur?.kind === 'wait' && !waitLogic.isDone()) waitApply({ kind: 'hit', idx: waitLogic.index() });
  }
  async function waitPass(opts) {
    const tl = timeline(song, level, opts);
    mountLane(tl, false, opts.bars);
    waitLogic = createWaitLogic(tl.events);
    cur = { kind: 'wait', events: tl.events, fing: songFingers(tl.events, fingerSpec) };
    waitBeat = waitLogic.beat(); lane.update(waitBeat); lastFinger = undefined; waitFinger();
    const out = await new Promise((resolve) => {
      clearInterval(waitIv);
      waitIv = setInterval(() => { if (stopReq || !ui.alive()) { clearInterval(waitIv); resolve('stop'); } }, 120);
      waitDone = (v) => { clearInterval(waitIv); resolve(v); };
    });
    cancelAnimationFrame(glideRaf); cur = null; paintFinger(null);
    return out;
  }

  // ---------- итог ----------
  let resultRes = null;
  function showOverlay(children) {
    result.replaceChildren(...children);
    result.hidden = false;
    refreshCtl();
    return new Promise((r) => { resultRes = r; });
  }
  let offResultKeys = null;
  function closeResult(v) { offResultKeys?.(); offResultKeys = null; result.hidden = true; const r = resultRes; resultRes = null; refreshCtl(); r?.(v); }
  const btn = (cls, label, v) => h('button', { class: `btn ${cls}`, onclick: () => closeResult(v) }, label);
  // клавиши на итоге: PageDown/Space/Enter = «Дальше» (или «Сам»), R/PageUp = «Ещё раз»; привязаны к самим кнопкам карточки
  function bindResultKeys(again, forward) {
    offResultKeys?.();
    offResultKeys = ui.hotkeys?.bind({ again, ...(forward ? { main: forward, next: forward } : {}) });
  }
  function showResult(verdict, canNext) {
    const st = verdict.stars;
    const again = btn('btn-ghost', '🔁 Ещё раз', 'again'), fwd = canNext ? btn('btn-gold', 'Дальше ▶', 'next') : null;
    const p = showOverlay([
      h('div', { class: 'sg-stars' }, ...[1, 2, 3].map((k) => h('span', { class: k <= st ? '' : 'off' }, '⭐'))),
      h('div', { class: 'sg-pct' }, `${Math.round(verdict.accuracy * 100)}%`),
      h('div', { class: 'sg-result-btns' }, again, fwd)]);
    bindResultKeys(again, fwd);
    return p;
  }
  // «Вместе» — тренировка: без звёзд, без рекорда; предлагаем сыграть самому
  function showTogetherDone() {
    const again = btn('btn-ghost', '🔁 Ещё раз', 'again'), fwd = btn('btn-gold', '🎸 Сам', 'solo');
    const p = showOverlay([
      h('div', { class: 'sg-stars' }, '🔔'),
      h('div', { class: 'sg-pct' }, 'Теперь сам?'),
      h('div', { class: 'sg-result-btns' }, again, fwd)]);
    bindResultKeys(again, fwd);
    return p;
  }
  // «Сам» без микрофона: звёзд нет, объясняем и предлагаем ещё раз
  function showNoStars(more) {
    const again = btn('btn-ghost', '🔁 Ещё раз', 'again'), fwd = more ? btn('btn-gold', 'Дальше ▶', 'next') : null;
    const p = showOverlay([h('div', { class: 'sg-nomic' },
      h('div', { class: 'sg-stars' }, '🎤'),
      h('div', { class: 'sg-pct sg-pct-sm' }, 'Звёзды появятся, когда включён микрофон'),
      h('div', { class: 'sg-result-btns' }, again, fwd))]);
    bindResultKeys(again, fwd);
    return p;
  }
  ui.onCancel(() => { offResultKeys?.(); resultRes?.('stop'); });

  // ---------- сценарий ----------
  let finishRes; const finished = new Promise((r) => { finishRes = r; });
  const showNext = () => { if (nextShown) return; nextShown = true; refreshCtl(); ui.setNext().then(() => { stopReq = true; finishRes('next'); }); };
  const waitAction = () => {
    paintFinger(null);
    return Promise.race([new Promise((r) => { playResolve = r; }), finished]).then((v) => { playResolve = null; return v === 'next' ? 'finish' : v; });
  };
  const afterAbort = async () => { if (gate) await gate; return waitAction(); }; // после объяснения ждём «Играть», сами не стартуем
  let best = null, runs = 0, passNo = 0;
  showStatic();
  await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };

  let action = 'play';
  while (ui.alive()) {
    if (action === 'finish') break;
    if (!result.hidden) closeResult('stop');
    stopReq = false;
    setRunning(true);
    if (practice === 'song') {
      const solo = !together;
      const judged = canJudge(); // решаем на каждый прогон: микрофон мог включиться или пропасть
      const out = await scoredPass({ bars: step.bars, countInBars: 1 }, { judged, double: !solo });
      setRunning(false);
      if (out.aborted) { action = await afterAbort(); continue; }
      if (!solo) { // тренировка: метки на дорожке есть, итога нет
        const c = await Promise.race([(ui.say(settingsNow().orchestraSolo ? common.song.nowSoloBand : common.song.nowSolo), showTogetherDone()), finished]);
        if (c === 'solo') { setTogether(false); action = 'play'; } else if (c === 'again') action = 'play'; else if (c === 'stop' || !ui.alive()) break; else action = 'finish';
        continue;
      }
      runs++;
      let choice = 'next';
      if (out.verdict) {
        const v = out.verdict;
        if (best == null || v.accuracy > best) best = v.accuracy;
        app.progress.update((s) => applySongResult(s, { songId: song.id, level, solo, fullSong, verdict: v, tempo: out.tempo }, recordSong));
        const adv = tempoAdvice({ accuracy: v.accuracy, tempo: out.tempo, base });
        const fin = runs >= repeats;
        const done = showResult(v, !fin);
        const lines = [pick(v.accuracy >= 0.6 ? common.praise : common.almost)];
        if (adv.line) lines.push(common[adv.line]);
        if (adv.action) { tempo = adv.tempo; tempoCtl.set(tempo); tempoCtl.hint(adv.action === 'slower'); }
        const my = ++passNo; // устаревший прогон (нажали «Ещё раз») не договаривает свои реплики поверх нового
        (async () => { for (const l of lines) { if (my !== passNo) break; await ui.say(l, v.accuracy >= 0.6 ? 'celebrate' : 'oops'); } })();
        if (fin) showNext();
        choice = await Promise.race([done, finished]);
      } else if (!listenOnly) { // без микрофона оценки нет: честно говорим, что звёзды ждут микрофон
        ui.say(common.song.noMic);
        const plan = noStarsPlan(runs, repeats);
        if (plan.showNext) showNext(); // как на пути с оценкой: «Дальше» урока доступно, пока карточка открыта
        choice = await Promise.race([showNoStars(plan.more), finished]);
      } else if (runs >= repeats) showNext();
      if (choice === 'again') { runs = Math.max(0, runs - 1); action = 'play'; continue; }
      if (choice === 'stop' || !ui.alive()) break;
      if (runs >= repeats) { action = await waitAction(); continue; }
      action = 'play';
    } else if (practice === 'wait') {
      const out = await waitPass({ bars: step.bars, countInBars: 1 });
      setRunning(false);
      // Асимметрия намеренная: полный проход «Жду» — настоящая практика (ребёнок сам играл каждую ноту), он может открыть «Дальше».
      // Проход «Вместе» в счёт не идёт: оркестр играет за ребёнка, поэтому там runs не растёт.
      const aw = afterWaitPass(out, runs, repeats);
      if (aw.leaveWait) { runs = aw.runs; setPractice('song'); if (aw.showNext) showNext(); await ui.say(common.song.waitDone, 'celebrate'); }
      action = await waitAction();
    } else {
      if (!loopSel) { setRunning(false); ui.say(common.song.loop); action = await waitAction(); continue; }
      for (let k = 0; ui.alive() && !stopReq; k++) {
        const out = await scoredPass(loopPass(k, loopSel, song), { judged: canJudge(), double: together });
        if (out.aborted) break;
        await new Promise((r) => ui.later(500, r));
      }
      setRunning(false);
      action = await afterAbort();
    }
  }
  if (!ui.alive()) return { score: null };
  transport?.stop(); cancelAnimationFrame(raf);
  return { score: best };
}
