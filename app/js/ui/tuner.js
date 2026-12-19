// Тюнер «сам узнаёт струну» (docs/superpowers/specs/2026-12-19-tyuner-design.md): дёрнул любую — стрелка для неё.
// Шкала с коридором (мин.–макс. за звук) и бегущий график последних 4 с; ✓ — по успокоившемуся звуку ±10 центов.
// Аккордий в тюнере говорит только в начале и в конце (это решают экраны): стрелка не замирает.
import { micEnableButton } from './mic-enable.js';
import { h, registerScreen, showScreen } from './screens.js';
import { s, inkOn } from './visuals/svg.js';
import { OPEN_STRINGS, stringColor } from '../core/notes.js';
import { ANIMALS, STRING_NAMES } from './visuals/geometry.js';
import { createTuneLogic } from '../steps/tune-logic.js';
import { voiceTalking, micOk, muteFor, holdListening } from '../steps/mic-util.js';

const ORD = { 1: 'Первая', 2: 'Вторая', 3: 'Третья', 4: 'Четвёртая', 5: 'Пятая', 6: 'Шестая' };
const CX = 300, CY = 285, R = 235, MAX_DEG = 70, SPAN = 50;
const COL = { ok: '#3ddc84', mid: '#ffd60a', bad: '#ff5a5a', idle: '#8d96c9' };
const OK = 10; // ✓ и зелёная зона шкалы — ±10 центов
const pt = (deg, r) => [CX + r * Math.sin((deg * Math.PI) / 180), CY - r * Math.cos((deg * Math.PI) / 180)];
const arc = (a, b, r) => { const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r); return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
const degOf = (c) => (Math.max(-SPAN, Math.min(SPAN, c)) / SPAN) * MAX_DEG;
const colorOf = (a) => (a <= OK ? COL.ok : a <= 30 ? COL.mid : COL.bad);
const signed = (c) => `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)}`;
const centWord = (n) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? 'центов' : b === 1 ? 'цент' : b >= 2 && b <= 4 ? 'цента' : 'центов'; };
const GRAPH_MS = 4000, GW = 600, GH = 120, GSPAN = 50; // бегущий график: 4 с, ±50 центов по высоте
const gy = (c) => GH / 2 - (Math.max(-GSPAN, Math.min(GSPAN, c)) / GSPAN) * (GH / 2 - 6);
const QUIET_MS = 450; // столько без замеров — звук затих: показываем итог

/** Звоночек «струна принята»: на нотах фа-диез и до-диез (у открытых струн таких нет). mute — глушить микрофон на звон
 *  (проверка струн); тюнер не глушит: логика сама отбрасывает дальние замеры, пока звенит (guard). */
export function tunerDing(app, { mute = true } = {}) {
  const a = app?.audio; if (!a?.synth || !a.ctx) return;
  if (mute) try { muteFor(app, 700); } catch { /* без микрофона — просто звон */ }
  const t = a.ctx.currentTime + 0.02;
  a.synth.bell(90, t, { gain: 0.16, dur: 0.55 });
  a.synth.bell(97, t + 0.1, { gain: 0.13, dur: 0.6 });
}

/**
 * createTuner(el, {strings, mic, app, onEvent, dadButton, onDone, isTalking, ding}) → {destroy(), logic, skip(), side}
 * strings — какие струны надо настроить (подсвечены; onDone — когда у всех ✓); узнаются и показываются все шесть.
 * onEvent({kind:'done'}) — у всех нужных струн ✓ (один раз): экран может сказать «Вся гитара настроена».
 * app — для образца ноты по нажатию на значок (synth.pluck) и глушения микрофона на это время.
 */
export function createTuner(el, { strings = [6, 5, 4, 3, 2, 1], mic, app = null, onEvent, dadButton = false, onDone, isTalking, ding }) {
  const logic = createTuneLogic({ need: strings });
  const root = h('div', { class: 'tn' });
  const label = h('div', { class: 'tn-label' });
  const hint = h('div', { class: 'tn-hint' });
  const cents = h('div', { class: 'tn-cents' });

  // стрелочный прибор: зоны, коридор звука, деления, стрелка
  const zones = [[-70, -42, COL.bad], [-42, -14, COL.mid], [-14, 14, COL.ok], [14, 42, COL.mid], [42, 70, COL.bad]]
    .map(([a, b, c]) => s('path', { d: arc(a, b, R), stroke: c, 'stroke-width': 40, fill: 'none', 'stroke-linecap': 'butt', opacity: 0.45, class: 'tn-zone' }));
  const band = s('path', { class: 'tn-band', d: '', stroke: '#fff', 'stroke-width': 54, fill: 'none', opacity: 0.4, 'stroke-linecap': 'round' });
  const ticks = [-50, -25, 0, 25, 50].map((c) => {
    const d = (c / SPAN) * MAX_DEG;
    const [x0, y0] = pt(d, R - 30), [x1, y1] = pt(d, R + 30);
    return s('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: '#0b1030', 'stroke-width': c === 0 ? 8 : 4, opacity: 0.8 });
  });
  const needle = s('g', { class: 'tn-needle' },
    s('line', { x1: CX, y1: CY, x2: CX, y2: CY - R - 24, stroke: '#fff', 'stroke-width': 12, 'stroke-linecap': 'round' }),
    s('circle', { cx: CX, cy: CY, r: 24, fill: '#fff' }));
  const gauge = s('svg', { viewBox: '0 20 600 300', class: 'tn-gauge', role: 'img', 'aria-label': 'Стрелка настройки' },
    ...zones, band, ...ticks,
    s('text', { x: 92, y: 306, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 800, fill: '#fff', text: 'Подтяни ↑' }),
    s('text', { x: 508, y: 306, 'text-anchor': 'middle', 'font-size': 34, 'font-weight': 800, fill: '#fff', text: 'Ослабь ↓' }),
    needle);

  // бегущий график: зелёная полоса ±10, линия цвета струны, цифры по краю
  const gLines = s('g', { class: 'tn-graph-lines' }); // по линии на звук — каждая цвета своей струны
  const graph = s('svg', { viewBox: `0 0 ${GW} ${GH}`, preserveAspectRatio: 'none', class: 'tn-graph', role: 'img', 'aria-label': 'Высота струны за 4 секунды' },
    s('rect', { x: 0, y: gy(OK), width: GW, height: gy(-OK) - gy(OK), fill: COL.ok, opacity: 0.28 }),
    s('line', { x1: 0, y1: gy(0), x2: GW, y2: gy(0), stroke: COL.ok, 'stroke-width': 2, opacity: 0.8 }),
    gLines);
  const graphBox = h('div', { class: 'tn-graph-box' }, graph,
    h('span', { class: 'tn-graph-n tn-graph-hi' }, `+${GSPAN}`), h('span', { class: 'tn-graph-n tn-graph-mid' }, '0'), h('span', { class: 'tn-graph-n tn-graph-lo' }, `−${GSPAN}`));

  // значки всех шести струн: ✓ — настроена, want — её надо настроить, live — звучит сейчас; нажатие — образец ноты
  const chipEls = [6, 5, 4, 3, 2, 1].map((st) => {
    const c = h('button', { class: 'tn-chip', 'aria-label': `Струна ${st}`, onclick: () => playRef(st) },
      h('span', { class: 'tn-chip-n' }, String(st)), h('span', { class: 'tn-chip-a' }, ANIMALS[st].emoji));
    c.style.setProperty('--c', stringColor(st));
    c.style.setProperty('--chip-ink', inkOn(stringColor(st)));
    return c;
  });
  const chipOf = (st) => chipEls[6 - st];
  const dadBtn = dadButton ? h('button', { class: 'btn btn-ghost tn-dad', onclick: () => skip() }, 'Папа настроил ✓') : null;
  const chipsCap = h('div', { class: 'tn-chips-cap' }, '🔊 Нажми — услышишь, как она должна звучать');
  root.append(h('div', { class: 'tn-gwrap' }, gauge, graphBox), h('div', { class: 'tn-side' }, label, hint, cents, h('div', { class: 'tn-chips' }, chipEls), chipsCap, dadBtn));
  el.append(root);

  let dead = false, quietTimer = 0, doneFired = false, lastT = 0, cur = null;
  let hist = []; // точки графика {t, c, s, gap}

  function paintChips() {
    const ok = logic.checked();
    for (const st of [6, 5, 4, 3, 2, 1]) {
      const c = chipOf(st);
      c.classList.toggle('done', ok.has(st));
      c.classList.toggle('want', strings.includes(st) && !ok.has(st));
      c.classList.toggle('live', st === cur);
    }
  }
  function paintLabel(st) {
    if (st == null) { label.replaceChildren(logic.allDone() ? 'Все струны настроены!' : 'Дёрни любую струну'); label.style.setProperty('--c', logic.allDone() ? COL.ok : '#fff'); return; }
    label.replaceChildren(`${ORD[st]} струна`, h('span', { class: 'tn-label-sub' }, `${STRING_NAMES[st]} ${ANIMALS[st].emoji}`));
    label.style.setProperty('--c', stringColor(st));
  }
  function setNeedle(c, state) {
    needle.style.transform = `rotate(${degOf(c)}deg)`;
    root.dataset.state = state === 'idle' ? 'idle' : Math.abs(c) <= OK ? 'ok' : Math.abs(c) <= 30 ? 'mid' : 'bad';
    const col = state === 'idle' ? COL.idle : colorOf(Math.abs(c));
    hint.style.color = col;
    return col;
  }
  function paintBand(range) {
    if (!range || !Number.isFinite(range.min)) { band.setAttribute('d', ''); return; }
    let a = degOf(range.min), b = degOf(range.max);
    if (b - a < 3) { const m = (a + b) / 2; a = m - 1.5; b = m + 1.5; }
    band.setAttribute('d', arc(a, b, R));
  }
  function paintGraph() {
    const end = hist.length ? hist[hist.length - 1].t : 0; // ось времени — по последнему замеру: затихло — график стоит
    const segs = [];
    for (const p of hist) {
      if (p.t < end - GRAPH_MS) continue;
      if (p.gap || !segs.length) segs.push({ s: p.s, d: '' });
      const x = (GW * (p.t - (end - GRAPH_MS))) / GRAPH_MS, seg = segs[segs.length - 1];
      seg.d += `${seg.d === '' ? 'M' : 'L'}${x.toFixed(1)} ${gy(p.c).toFixed(1)} `;
    }
    gLines.replaceChildren(...segs.map((g) => s('path', { class: 'tn-graph-line', d: g.d.trim(), fill: 'none', stroke: stringColor(g.s), 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })));
  }
  function say(text, sub) { hint.textContent = text; cents.textContent = sub ?? ''; }
  function idle() { cur = null; setNeedle(0, 'idle'); paintChips(); paintLabel(null); say(''); }
  function fire(kind, string) { try { onEvent?.({ kind, string }); } catch (e) { console.warn(e); } }
  function finish() {
    if (doneFired) return;
    doneFired = true;
    fire('done', null);
    onDone?.();
  }
  function skip() { finish(); }
  function quiet() { // звук затих: стрелка тусклая на успокоившемся значении, коридор и график стоят до следующего щипка
    if (dead) return;
    const q = logic.quiet();
    root.dataset.quiet = '1';
    if (!q) { idle(); return; }
    setNeedle(q.cents, 'on');
    const c = Math.round(q.cents);
    if (q.state === 'ok') say(logic.checked().has(q.string) ? 'Точно! ✓' : 'Точно!', logic.allDone() ? 'Все струны ✓' : 'Дёрни следующую');
    else say(`Было ${signed(c)} — дёрни ещё`, q.state === 'low' ? 'Подтяни ↑' : 'Ослабь ↓');
  }
  function playRef(st) { // образец ноты ~2 с; микрофон это время молчит, чтобы тюнер не принял её за струну
    const a = app?.audio; if (!a?.synth?.pluck || !a.ctx) return;
    try { muteFor(app, 2300); } catch { /* без микрофона — просто звук */ }
    a.synth.pluck(OPEN_STRINGS[st - 1].midi, a.ctx.currentTime + 0.03, { gain: 0.4, dur: 2 });
  }

  const offNote = mic.on('note', (ev) => {
    if (dead || !(ev.freq > 0)) return;
    if (isTalking?.()) return; // Аккордий говорит (только в начале и в конце) — его голос не струна
    const tMs = ev.tMs ?? performance.now();
    const r = logic.feed({ freq: ev.freq, tMs });
    if (!r) return;
    clearTimeout(quietTimer);
    quietTimer = setTimeout(quiet, QUIET_MS);
    delete root.dataset.quiet;
    const newSound = r.string !== cur || tMs - lastT > QUIET_MS;
    hist.push({ t: tMs, c: r.cents, s: r.string, gap: newSound });
    while (hist.length && hist[0].t < tMs - GRAPH_MS - 500) hist.shift();
    lastT = tMs; cur = r.string;
    setNeedle(r.cents, 'on'); paintBand(r.range); paintGraph(); paintLabel(r.string);
    const c = Math.round(r.cents);
    if (r.state === 'ok') say('Точно!', '');
    else if (r.state === 'low') say(r.far ? 'Сильно ниже — подтяни ↑' : 'Подтяни ↑', `${signed(c)} ${centWord(c)}`);
    else say(r.far ? 'Сильно выше — ослабь ↓' : 'Ослабь ↓', `${signed(c)} ${centWord(c)}`);
    if (r.checked) { logic.guard(tMs + 900); try { ding?.(); } catch { /* звук не обязателен */ } }
    paintChips();
    if (r.allDone) finish();
  });
  const offOnset = mic.on('onset', (ev) => { if (!dead && ev?.freq > 0) logic.pluck(); }); // новый щипок той же струны — новый звук
  mic.tail?.(true);
  // слушает, как шаги урока: фильтр эха не учится на гитаре, а не сошёлся он (звуковая карта, наушники — эха нет вовсе) —
  // через 1,5 с сырой микрофон. Без этого любой звук приложения глушил стрелку: оценка эха = весь сигнал, запас 0 дБ
  const release = app?.mic === mic ? holdListening(app) : (mic.listening?.(true), () => mic.listening?.(false));

  idle();
  return {
    logic, skip, side: root.querySelector?.('.tn-side') ?? null,
    destroy() { dead = true; clearTimeout(quietTimer); offNote?.(); offOnset?.(); mic.tail?.(false); release(); root.remove(); },
  };
}

// ---------- экран «Тюнер» (из home): все шесть струн, без завершения ----------
let current = null;
function tunerScreen(el, params, app) {
  const common = app.content.common;
  app.akkordiy.pose('guitar');
  const noMicHint = !micOk(app); // микрофона нет: стрелка не двинется, говорим об этом прямо и ведём в проверку звука
  el.append(h('div', { class: 'topbar' },
    h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '◀ Домой'),
    h('h1', { class: 'screen-title' }, '🎸 Тюнер'),
    noMicHint ? h('div', { class: 'tn-nomic-bar' }, h('span', { class: 'tn-nomic-cap' }, 'Микрофон выключен'),
      micEnableButton(app, { onOk: () => el.querySelector('.tn-nomic-cap')?.remove() }),
      app.aecOn === false ? null : h('button', { class: 'btn btn-teal tn-nomic-btn', onclick: () => showScreen('soundcheck') }, '🔊 Проверка звука')) : null));
  const box = h('div', { class: 'tn-screen' });
  el.append(box);
  if (app.dev) app.mic.start?.();
  // Аккордий — только в начале и «Вся гитара настроена» в конце: пока он говорит, тюнер не слушает (стрелка не должна замирать)
  current = createTuner(box, {
    strings: [6, 5, 4, 3, 2, 1], mic: app.mic, app, isTalking: () => voiceTalking(app), ding: () => tunerDing(app, { mute: false }),
    onEvent: ({ kind }) => { if (kind === 'done') app.akkordiy.say(common.tuner.done); },
  });
  app.akkordiy.say(noMicHint ? common.tunerNoMic : common.tuner.start);
}
export function registerTuner() {
  registerScreen('tuner', { mount: tunerScreen, unmount() { current?.destroy(); current = null; } });
}
