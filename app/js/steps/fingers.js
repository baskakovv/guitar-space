// Шаг fingers «Свой палец — свой лад»: упражнения «Лесенка» (лады 1-2-3 по порядку под метроном) и «Якорь»
// (палец 1 стоит на ладу, палец 3 стучит по другому, потом палец 3 уходит — до звучит без нового щипка).
// Микрофон не видит пальцы, поэтому «честность» ловит логика fingers-logic.js; здесь сцена, реплики и оценка.
import { h } from '../ui/screens.js';
import { renderFretboard } from '../ui/visuals/fretboard.js';
import { freqToMidi, sfToMidi, parseSF, midiToName } from '../core/notes.js';
import { createAnchor, createLadder, drillScore } from './fingers-logic.js';
import { createDullWatch, slipOf } from '../core/fret-watch.js';
import { wasSeen, markSeen } from './song-logic.js';
import { ensureMic, micOk, listen, voiceTalking } from './mic-util.js';

export const SAY_GAP_MS = 2500; // подсказки Аккордия — не чаще, чтобы не тараторил
const DULL_SHOW_MS = 3500;
const DAD_LADDER = 'Лесенка: пальцы 1-2-3 по ладам одной струны, по щипку на лад, под щелчки метронома. Приложение слышит только высоту, поэтому проверяет порядок нот.';
const DAD_ANCHOR = 'Якорь: щипните один раз, палец 1 стоит на ладу, палец 3 стучит по струне без нового щипка и уходит. Если палец 1 тоже ушёл, прозвучит открытая струна или новый щипок, и упражнение не засчитает круг.';
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const same = (a, b) => a === b || Math.abs(a - b) === 12;
const sol = (midi) => midiToName(midi).solfege;
const GUITAR = [38, 88]; // всё вне гитарного диапазона (щелчок метронома, хлопок) — не нота ребёнка

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const L = common.fingers;
  const anchorMode = step.drill === 'anchor';
  const now = () => (app.now ? app.now() : performance.now());
  ui.layout('wide');
  ui.pose('explain');
  ui.showDadTip(step.dad ?? (anchorMode ? DAD_ANCHOR : DAD_LADDER));
  ensureMic(app);

  // ---------- цели ----------
  const need = anchorMode ? step.rounds * step.pairs.length : step.rounds;
  const pairs = anchorMode ? step.pairs.map(([lo, hi]) => ({ lo, hi, low: sfToMidi(lo), high: sfToMidi(hi), open: sfToMidi(`${parseSF(lo).string}-0`) })) : [];
  const ladderSf = anchorMode ? [] : step.frets.map((f) => `${step.string}-${f}`);
  const ladderMidis = ladderSf.map(sfToMidi);
  const maxFret = anchorMode ? Math.max(...pairs.map((p) => parseSF(p.hi).fret)) : Math.max(...step.frets);
  const fretted = anchorMode ? () => pairs.flatMap((p) => [p.low, p.high]) : () => ladderMidis;

  let pi = 0, pairHonest = 0, honest = 0, tried = false, active = false;
  let anchor = anchorMode ? mkAnchor(0) : null;
  const ladder = anchorMode ? null : createLadder({ midis: ladderMidis, rounds: step.rounds });
  const dull = createDullWatch();
  function mkAnchor(i) { const p = pairs[i]; return createAnchor({ low: p.low, high: p.high, open: p.open, soft: false }); }
  const total = () => (anchorMode ? honest : ladder.runs());

  // ---------- сцена ----------
  const scene = h('div', { class: 'fg' });
  const fbHost = h('div', { class: 'fg-fb' });
  const count = h('div', { class: 'fg-count' });
  const dots = [];
  for (let i = 0; i < need; i++) { const d = h('span', {}, '○'); dots.push(d); count.append(d); }
  const paintCount = () => dots.forEach((d, i) => { const on = i < total(); d.textContent = on ? '★' : '○'; d.className = on ? 'on' : ''; });
  const lights = [];
  const lightsRow = h('div', { class: 'fg-lights', hidden: !anchorMode });
  for (let i = 0; i < 3; i++) { const l = h('div', { class: 'fg-light' }); lights.push(l); lightsRow.append(l); }
  const setLights = (n) => lights.forEach((l, i) => l.classList.toggle('on', i < n));
  const paintLights = () => {
    if (!anchorMode) return;
    const p = pairs[pi], lo = sol(p.low), hi = sol(p.high);
    lights[0].textContent = `① щипок ${lo}`; lights[1].textContent = `② стук ${hi}`; lights[2].textContent = `③ отпусти — ${lo}`;
  };
  const dullTab = h('div', { class: 'fg-dull', hidden: true }, L.dull.text);
  const beat = h('div', { class: 'fg-beat', hidden: anchorMode });
  const result = h('div', { class: 'fg-result', hidden: true });
  const micOff = h('div', { class: 'fg-micoff', hidden: true }, 'Микрофон выключен — упражнение пропустим');
  scene.append(count, lightsRow, fbHost, dullTab, beat, result, micOff);
  stage.append(scene);
  const fb = renderFretboard(fbHost, { frets: Math.min(5, Math.max(4, maxFret + 1)), labels: 'none', neckOnly: true, namePill: false });
  ui.onCancel(() => { fb.destroy?.(); scene.remove(); });

  function paintBoard() {
    if (anchorMode) {
      const p = pairs[pi];
      fb.setMarks([{ sf: p.hi, finger: parseSF(p.hi).fret, dim: anchor.stage() === 'idle' || anchor.stage() === 'low' }, { sf: p.lo, finger: parseSF(p.lo).fret }]);
    } else {
      const i = ladder.index();
      fb.setMarks(ladderSf.map((sf, k) => ({ sf, finger: step.frets[k], dim: k !== i })));
    }
  }
  const shake = () => { scene.classList.remove('shake'); void scene.offsetWidth; scene.classList.add('shake'); };
  paintCount(); paintLights(); paintBoard();

  // ---------- без микрофона: упражнения не засчитывают пальцы ----------
  if (!micOk(app)) {
    micOff.hidden = false;
    await ui.setNext();
    return { score: null };
  }

  // ---------- реплики: не чаще раза в 2,5 с и не поверх речи ----------
  let lastSayAt = -Infinity;
  function speak(line, pose) {
    if (!line || !active) return false;
    const t = now();
    if (t - lastSayAt < SAY_GAP_MS || voiceTalking(app)) return false;
    lastSayAt = t;
    ui.say(line, pose);
    return true;
  }
  const BROKEN = { pluck: L.pluck, open: L.open, other: L.other, gap: L.gap };

  let finish = null;
  const finished = new Promise((r) => { finish = r; });
  const stop = (why) => { if (!active) return; active = false; metro = false; finish(why); };

  function onAnchor(r) {
    if (!r || !active) return;
    if (r.kind === 'start') { tried = true; setLights(1); }
    else if (r.kind === 'up') setLights(2);
    else if (r.kind === 'done') {
      tried = true; setLights(3);
      honest += 1; pairHonest += 1; paintCount();
      if (honest >= need) { paintBoard(); return stop('done'); }
      if (pairHonest >= step.rounds) { pi += 1; pairHonest = 0; anchor = mkAnchor(pi); paintLights(); }
      speak(L.honest, 'celebrate');
      ui.later(500, () => setLights(0));
    } else if (r.kind === 'broken') {
      tried = true; setLights(0); shake();
      speak(BROKEN[r.reason], 'explain');
    }
    paintBoard();
  }

  // ---------- метроном (только «Лесенка») ----------
  let metro = false, beatN = 0;
  const tick = () => {
    if (!metro || !ui.alive()) return;
    app.audio?.synth?.click?.(app.audio.ctx.currentTime, beatN++ % 4 === 0);
    beat.classList.remove('hit'); void beat.offsetWidth; beat.classList.add('hit');
    ui.later(Math.round(60000 / (step.tempo ?? 60)), tick);
  };

  // ---------- «глухо» ----------
  let gotNote = false, lastLevelT = null;
  function onDull(r) {
    if (r !== 'dull') return;
    dullTab.hidden = false;
    ui.later(DULL_SHOW_MS, () => { dullTab.hidden = true; });
    speak(L.dull, 'explain');
  }

  // ---------- микрофон ----------
  listen(app, ui, 'level', (ev) => {
    if (!active) return;
    const t = now();
    if (lastLevelT != null && !gotNote) onDull(dull.note(null, lastLevelT)); // кадр без высоты
    gotNote = false; lastLevelT = t;
    if (anchorMode) onAnchor(anchor.level(ev.rms, t));
  });
  listen(app, ui, 'note', (ev) => {
    if (!active) return;
    const midi = ev.midi ?? Math.round(freqToMidi(ev.freq));
    const t = now();
    gotNote = true;
    onDull(dull.note(midi, t));
    if (anchorMode) onAnchor(anchor.note(midi, t));
  });
  listen(app, ui, 'onset', (ev) => {
    if (!active || !(ev.freq > 0) || voiceTalking(app)) return;
    const midi = Math.round(freqToMidi(ev.freq));
    if (midi < GUITAR[0] || midi > GUITAR[1]) return;
    dull.pluck(now(), fretted().some((m) => same(midi, m)));
    if (anchorMode) return; // щипок «Якоря» логика находит сама по громкости
    const want = ladderSf[ladder.index()];
    const r = ladder.feed(midi);
    if (r) tried = true;
    // круг пройден — звон, без голоса: метроном идёт, а пока Аккордий говорит, щипки следующего круга не слышны
    if (r === 'run') { paintCount(); if (ladder.done()) return stop('done'); app.audio?.synth?.chime?.('star'); }
    else if (r === 'wrong') {
      shake();
      const slip = slipOf(want, midi); // вместо ладовой ноты прозвучала открытая струна: палец не прижал
      speak(slip ? L[`slip${slip.finger}`] : null, 'explain');
    }
    paintBoard();
  });
  app.mic.tail?.(true);
  ui.onCancel(() => app.mic.tail?.(false));

  // ---------- ход шага ----------
  const key = ['fingers', ui.lesson?.id ?? 'free', ui.info?.index ?? '', step.drill].join('|');
  const prompt = step.prompt ?? (anchorMode ? L.anchorWarmup : L.ladder);
  if (!wasSeen(app, key)) {
    await ui.say(prompt, 'explain');
    if (!ui.alive()) return { score: null };
    markSeen(app, key);
  }
  ui.pose('guitar');
  active = true;
  if (!anchorMode) { metro = true; tick(); }
  if (anchorMode && step.seconds > 0) ui.later(step.seconds * 1000, () => stop('time'));
  const next = ui.setNext().then(() => 'next');
  const first = await Promise.race([next, finished]);
  if (!ui.alive()) return { score: null };
  active = false; metro = false;
  if (first !== 'next') {
    // все круги пройдены или время вышло: итог на экране, «Дальше» остаётся
    const ok = total() >= need;
    result.hidden = false;
    result.textContent = ok ? `Готово! ${need} из ${need}` : `Получилось: ${total()} из ${need}`;
    if (ok) {
      app.audio?.synth?.chime?.('star');
      ui.pose('celebrate');
      await ui.say(anchorMode ? L.honest : L.run, 'celebrate');
      if (!ui.alive()) return { score: null };
      await ui.say(pick(common.praise), 'celebrate');
    } else if (tried && common.almost?.length) await ui.say(pick(common.almost), 'explain');
    if (!ui.alive()) return { score: null };
    await next;
  }
  return { score: drillScore(total(), need, tried) };
}
