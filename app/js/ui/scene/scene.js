// Сцена песни: гриф сверху, дорожка во всю ширину под ним. Живёт весь шаг; каждый прогон начинается с load().
// Рисует на прозрачном canvas; шапка и цифры счёта — элементы страницы. Микрофон, оценка и режимы — в steps/song.js.
import { midiToName, parseSF } from '../../core/notes.js';
import { leftFingerFor, rhythmSyllable } from '../visuals/geometry.js';
import { createStreak } from '../visuals/lane-fx.js';
import { sceneTargets, targetsAt, heardSpot, heardText, heatOf, barStates } from './logic.js';
import { sceneLayout } from './layout.js';
import { noteView } from './note-view.js';
import { createPainter } from './paint.js';
import { createNotation, glyphOf, beams } from './notation.js';
import { createFpsGuard } from './fps-guard.js';
import { SPACE } from './theme.js';

const GROW_MS = 400, FLASH_MS = 350, VIEW_MS = 300, PLATE_MS = 1150, VERDICT_MS = 750, TAG_MS = 1200;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mk = (cls, text) => { const e = document.createElement('div'); e.className = cls; if (text != null) e.textContent = text; return e; };
const sfs = (e) => (e ? e.sf.join('+') : '');

function browserEnv() {
  return {
    now: () => performance.now(), raf: (f) => requestAnimationFrame(f), caf: (id) => cancelAnimationFrame(id),
    canvas: () => { const canvas = document.createElement('canvas'); return { canvas, ctx: canvas.getContext('2d') }; },
    makeCanvas: undefined, calm: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, search: globalThis.location?.search ?? '',
  };
}

/**
 * createSongScene(host, {neck, frets, showFingers, onHeat(k), onStreak(n), onLayout(layout), env}) →
 * {el, legendHost, load(tl), update(beat), mark(idx, state, {quiet, heard}), tag(idx, kind), wait(idx), learn(on), phase(text), resize(), layout(), destroy()}
 * onLayout получает раскладку, к которой сцена идёт (место Аккордия едет туда само, стилями).
 */
export function createSongScene(host, { neck = true, frets = 5, showFingers = true, onHeat, onStreak, onLayout, env: given } = {}) {
  const env = { ...browserEnv(), ...given };
  const painter = createPainter({ theme: SPACE, ...(env.makeCanvas ? { makeCanvas: env.makeCanvas } : {}) });
  const score = createNotation(SPACE);
  const { canvas, ctx } = env.canvas();
  canvas.className = 'sc-canvas'; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Гриф и дорожка нот');

  const el = mk('sc'), head = mk('sc-head'), bars = mk('sc-bars'), phaseEl = mk('sc-phase'), run = mk('sc-run'), runNum = mk('sc-run-num', '0'), countEl = mk('sc-count', ''), legendHost = mk(neck ? 'sc-legend col' : 'sc-legend'); // col — пальцы столбиком справа от грифа
  run.append(runNum, mk('sc-run-cap', 'подряд')); run.hidden = true;
  head.append(bars, phaseEl, run);
  el.append(canvas, head, legendHost, countEl);
  const fpsEl = new URLSearchParams(env.search).get('fps') === '1' ? mk('sc-fps') : null;
  if (fpsEl) el.append(fpsEl);
  host.append(el);

  let tl = { events: [], rests: [], pairs: [], beatsPerBar: 4, countInBeats: 0, totalBeats: 0, firstBarNo: 1, fingers: [], count: true, countLabels: null };
  let w = 0, h = 0, L = null, minGap = 0.5, beat = -0.01, waitIdx = null, target = { now: -1, next: -1 };
  let learnOn = false, grow = 0, growFrom = 0, growAt = -Infinity;
  let states = new Map(), since = new Map(), tags = new Map(), flash = null, streak = createStreak({ every: 5 });
  let frame = 0, busyUntil = -Infinity, drawnAt = -Infinity, updatedAt = -Infinity, dead = false, lite = false, shownCount = '', barEls = [], barSig = [];
  const guard = createFpsGuard();
  const fps = { from: 0, n: 0 };

  const setData = (k, v) => { const s = String(v); if (el.dataset[k] !== s) el.dataset[k] = s; };
  const smooth = (k) => k * k * (3 - 2 * k);
  const layoutAt = (k) => sceneLayout({ w, h, grow: smooth(k), neck, frets, minGap });

  function relayout() { L = w > 0 && h > 0 ? layoutAt(grow) : null; if (L) placeHtml(); }
  /** Цифры счёта — у начала дорожки; буквы пальцев — между грифом и Аккордием. */
  function placeHtml() {
    const left = L.neck ? L.neck.x + L.neck.w + 14 : 16;
    countEl.style.top = `${L.lane.y + L.lane.h / 2}px`; countEl.style.width = `${L.nowX - 60}px`;
    legendHost.hidden = !L.legend; legendHost.style.left = `${left}px`; legendHost.style.width = `${Math.max(0, L.cat.x - left - 10)}px`; legendHost.style.bottom = `${h - L.lane.y + 8}px`;
  }
  function tellLayout() { if (w > 0 && h > 0) onLayout?.(layoutAt(learnOn ? 1 : 0)); }
  function resize() {
    if (dead) return;
    const b = host.getBoundingClientRect(), nw = Math.round(b.width), nh = Math.round(b.height);
    if (nw === w && nh === h) return;
    w = nw; h = nh;
    const k = Math.min(globalThis.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    painter.reset(); relayout(); tellLayout(); draw();
  }

  // ---------- кадры: update рисует сразу; свой цикл нужен только росту грифа и гаснущим эффектам ----------
  function wake(ms = 0) { if (dead) return; busyUntil = Math.max(busyUntil, env.now() + ms); if (!frame) frame = env.raf(tick); }
  function tick() {
    frame = 0;
    if (dead) return;
    const t = env.now(), live = t < busyUntil;
    if (live) frame = env.raf(tick);
    // пока шаг сам зовёт update каждый кадр, второй рисунок не нужен; последний кадр — всегда: он стирает догоревшие эффекты
    if (!live || (t - updatedAt > 50 && t - drawnAt > 4)) draw();
  }

  // ---------- рисунок ----------
  function draw() {
    const t = env.now(); drawnAt = t;
    if (growAt > -Infinity) {
      const k = clamp((t - growAt) / GROW_MS), to = learnOn ? 1 : 0;
      grow = growFrom + (to - growFrom) * k; if (k >= 1) { grow = to; growAt = -Infinity; }
      relayout();
    }
    if (!L) return;
    ctx.clearRect(0, 0, w, h);
    if (L.neck) drawNeck(t);
    drawLane(t);
  }
  const colorOf = (midi) => midiToName(midi).color;
  const midiAt = (e, i) => e.midis?.[i];

  function drawNeck(t) {
    const N = L.neck, big = grow > 0.5 ? layoutAt(1).neck : layoutAt(0).neck;
    const pos = painter.neck(ctx, N, { frets, sprite: { key: grow > 0.5 ? 'learn' : 'song', w: big.w, h: big.h } });
    const row = ((N.h - 36) * 0.8) / 5, r1 = Math.min((N.h - 36) * (0.125 - 0.03 * smooth(grow)), (N.w / frets) * 0.32), rOf = (e) => (e.sf.length > 1 ? Math.min(r1, row * 0.5) : r1);
    const now = tl.events[target.now], next = tl.events[target.next], single = (e) => e && e.sf.length === 1;
    const at = (e, i) => { const p = parseSF(e.sf[i]); return pos(p.string, p.fret); };
    const marks = (e, k, opts) => e.sf.forEach((sf, i) => {
      const { fret } = parseSF(sf), col = colorOf(midiAt(e, i)), finger = fret ? leftFingerFor(fret, e.leftFinger ?? null) : null;
      painter.mark(ctx, at(e, i), { r: rOf(e) * k, col, text: fret ? String(finger) : '0', finger, open: !fret, maxX: N.x + N.w, ...opts, name: opts.named && single(e) ? midiToName(midiAt(e, i)).solfege : null });
    });
    if (learnOn && waitIdx != null && single(now) && single(next)) painter.hop(ctx, at(now, 0), at(next, 0), N.h * 0.14, smooth(grow));
    // приём на большом грифе: куда вести струну (к толстым — с тонких, к тонким — с толстых) и между какими ладами молоточек или сдёргивание
    if (learnOn && now?.tech === 'b') { const p = at(now, 0); score.pushed(ctx, { x0: N.x + 16, x1: N.x + N.w - 16, at: p, push: row * (now.semis === 1 ? 0.55 : 0.8) * (parseSF(now.sf[0]).string <= 3 ? 1 : -1), r: r1, semis: now.semis ?? 2 }); }
    for (const i of learnOn ? [target.now, target.next] : []) { const e = tl.events[i], prev = tl.events[i - 1]; if (prev && (e?.tech === 'h' || e?.tech === 'p')) score.slur(ctx, at(prev, 0), at(e, 0), r1, e.tech); }
    if (next) marks(next, 0.8, { alpha: next.sf.length > 1 ? 0.26 : 0.45 });
    if (now) marks(now, 1, { named: true, shine: lite ? 0 : now.sf.length > 1 ? 0.22 : 0.55 });
    if (!learnOn || !flash) return; // в «Песне» гриф показывает только следующую ноту
    const a = 1 - clamp((t - flash.t - 500) / (VERDICT_MS - 500)); if (a <= 0) return;
    const e = tl.events[flash.idx];
    if (flash.tone === 'ok') e.sf.forEach((_, i) => painter.verdict(ctx, at(e, i), rOf(e), 'ok', a));
    else if (flash.spot) painter.verdict(ctx, pos(flash.spot.string, flash.spot.fret), r1, 'no', a);
  }

  function drawLane(t) {
    const { lane, nowX, ppb, r, rowGap } = L, yOf = (s) => lane.y + L.top + (s - 1) * rowGap, xOf = (b) => nowX + (b - beat) * ppb;
    painter.band(ctx, w, lane, nowX);
    const from = beat - nowX / ppb, to = beat + (w - nowX) / ppb, first = tl.countInBeats, step = tl.beatsPerBar;
    for (let b = Math.ceil(from); b <= to; b++) painter.beat(ctx, xOf(b), lane);
    for (let k = Math.max(0, Math.floor((from - first) / step)); first + k * step < Math.min(to + 1, tl.totalBeats - 0.01); k++) {
      const x = xOf(first + k * step) - r * 1.25; if (x > 62) painter.barline(ctx, x, lane, tl.firstBarNo + k);
    }
    painter.strings(ctx, w, yOf);
    const lit = flash ? 1 - clamp((t - flash.t) / FLASH_MS) : 0;
    painter.nowLine(ctx, nowX, lane, { tone: lit > 0 ? flash.tone : null, k: lit, glowing: !lite });

    const size = Math.min(21, lane.h * 0.085), wordY = lane.y + lane.h * 0.93;
    const signs = size >= 16, gh = size * 1.35, gy = wordY + size * 0.32; // места мало — первыми уходят значки, слоги остаются
    const word = (e) => e.syl ?? rhythmSyllable(e.durBeats), glyphX = (e) => xOf(e.beat) - word(e).length * size * 0.28 - size * 0.62;
    const beamed = new Set(tl.pairs.flat());
    for (const q of tl.rests) {
      const x = xOf(q.beat); if (x > w + 40 || x < 40) continue;
      ctx.save(); ctx.globalAlpha = clamp((x - 62) / 30); score.rest(ctx, glyphOf(q.durBeats), x, yOf(3.5), rowGap * 1.5); ctx.restore();
      painter.syllable(ctx, x, wordY, 'ш', size, clamp((x - 62) / 30) * 0.75);
    }
    tl.events.forEach((e, i) => {
      const x = xOf(e.beat), end = xOf(e.beat + e.durBeats);
      if (x > w + 60 || end < -40) return;
      const many = e.sf.length > 1, q = many ? Math.min(r, rowGap * 0.47) : r, state = states.get(i) ?? null;
      const view = noteView({ state, ageMs: t - (since.get(i) ?? -Infinity), calm: env.calm }), strings = e.sf.map((sf) => parseSF(sf).string), ys = strings.map(yOf);
      ctx.save(); ctx.globalAlpha = clamp((x - 46) / 50); // у номеров струн нота растворяется, а не обрезается
      e.sf.forEach((_, k) => { if (!many || e.durBeats >= 1) painter.tail(ctx, x, end - q * 1.15, ys[k], q, colorOf(midiAt(e, k)), { state, litTo: nowX }); });
      if (many) painter.chord(ctx, { x, ys, r: q, name: e.chord ?? null, nameY: lane.y + lane.h * 0.065, arrowY: wordY, up: e.up ?? null, state });
      const top = strings.indexOf(Math.min(...strings)); // палец правой руки у аккорда — у верхней ноты
      e.sf.forEach((sf, k) => painter.note(ctx, { x, y: ys[k], r: q, col: colorOf(midiAt(e, k)), text: String(parseSF(sf).fret), view: many ? { ...view, ring: null, badge: null } : view, finger: showFingers && k === top ? tl.fingers?.[i] ?? null : null, current: i === target.now && !many && !state }));
      ctx.restore();
      if (!many && !state) {
        const seen = clamp((x - 62) / 30); painter.syllable(ctx, x, wordY, word(e), size, seen);
        if (signs && seen > 0) { ctx.save(); ctx.globalAlpha = seen; score.glyph(ctx, glyphOf(e.durBeats), glyphX(e), gy, gh, { beamed: beamed.has(i) }); ctx.restore(); }
      }
      if (e.tech && x > 62) {
        const prev = tl.events[i - 1], here = { x, y: ys[0] };
        if (e.tech === 'b') score.bend(ctx, here, q, e.semis ?? 2, lane.y); else if (prev) score.slur(ctx, { x: Math.max(62, xOf(prev.beat)), y: ys[0] }, here, q, e.tech);
      }
      const tag = tags.get(i); if (tag) painter.tag(ctx, Math.max(100, x), ys[top] - q - 14, tag.kind, clamp((1 - (t - tag.t) / TAG_MS) / 0.35));
    });
    if (signs) for (const [a, b] of tl.pairs) { const A = tl.events[a], B = tl.events[b]; if (!states.get(a) && !states.get(b) && A.sf.length === 1 && B.sf.length === 1 && xOf(A.beat) > 80 && xOf(A.beat) < w + 40) score.beam(ctx, glyphX(A), glyphX(B), gy, gh); }
    painter.stringBadges(ctx, yOf, clamp(rowGap * 0.4, 11, 20));
    if (flash?.tone === 'ok' && !lite && !env.calm && tl.events[flash.idx].sf.length === 1) painter.ring(ctx, nowX, yOf(parseSF(tl.events[flash.idx].sf[0]).string), r, clamp((t - flash.t) / FLASH_MS));
    if (learnOn && flash?.tone === 'no') {
      const a = 1 - clamp((t - flash.t - PLATE_MS + 250) / 250);
      if (a > 0) painter.plate(ctx, nowX - r * 1.6 - 10, L.neck ? lane.y - 2 : lane.y + lane.h * 0.085, 20, flash.text, a);
    }
  }

  // ---------- шапка, счёт, данные для проверок ----------
  function paintBars() {
    const now = barStates(tl.events, states, beat, tl);
    if (now.length !== barEls.length) { barEls = now.map(() => { const b = mk('sc-bar'); b.append(mk('sc-bar-fill')); return b; }); barSig = []; bars.replaceChildren(...barEls); }
    now.forEach((s, i) => {
      const pct = Math.round(s.fill * 20) * 5, sig = `${pct}${s.bad}`; if (barSig[i] === sig) return; barSig[i] = sig;
      barEls[i].children[0].style.width = `${pct}%`; if (s.bad) barEls[i].dataset.bad = '1'; else delete barEls[i].dataset.bad;
    });
  }
  function paintTargets() { target = waitIdx != null ? targetsAt(tl.events, waitIdx) : sceneTargets(tl.events, beat); setData('now', sfs(tl.events[target.now])); setData('next', sfs(tl.events[target.next])); }
  function paintCount() {
    const on = tl.count && beat >= 0 && beat < tl.countInBeats, n = Math.floor(beat), s = on ? String(tl.countLabels?.[n] ?? n + 1) : '', key = on ? `${n}` : '';
    if (key === shownCount) return; shownCount = key; countEl.textContent = s;
    if (on && !env.calm) countEl.animate?.([{ transform: 'translateY(-50%) scale(.6)', opacity: 0 }, { transform: 'translateY(-50%) scale(1)', opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }
  function paintScore() {
    const n = { hit: 0, wrong: 0, miss: 0 }; for (const s of states.values()) n[s]++;
    setData('hits', n.hit); setData('wrongs', n.wrong); setData('misses', n.miss); setData('streak', streak.count);
    runNum.textContent = String(streak.count); run.hidden = streak.count < 2;
    paintBars(); onHeat?.(heatOf(states, tl.events.filter((e) => !e.tech).length));
  }

  // ---------- вызовы ----------
  function load(next) {
    if (dead) return;
    tl = { count: true, countLabels: null, fingers: [], firstBarNo: 1, rests: [], ...next }; tl.pairs = beams(tl.events);
    const gaps = tl.events.slice(1).map((e, i) => e.beat - tl.events[i].beat).filter((g) => g > 0);
    minGap = Math.max(0.25, Math.min(1, ...gaps));
    states = new Map(); since = new Map(); tags = new Map(); flash = null; waitIdx = null; streak = createStreak({ every: 5 }); beat = -0.01; updatedAt = -Infinity; shownCount = ''; countEl.textContent = '';
    relayout(); paintTargets(); paintScore(); draw();
  }
  function update(b) {
    if (dead) return;
    const t = env.now();
    // в «Жду» дорожка едет рывками между нотами: по этим паузам плавность не меряем
    if (waitIdx == null && guard.feed(t - updatedAt) && !lite) { lite = true; setData('lite', 1); }
    updatedAt = t; beat = b;
    if (fpsEl) { fps.n++; if (t - fps.from >= 1000) { fpsEl.textContent = `${Math.round((fps.n * 1000) / (t - fps.from))} к/с${lite ? ' · упрощённо' : ''}`; fps.from = t; fps.n = 0; } }
    paintTargets(); paintCount(); paintBars(); draw();
  }
  /** quiet — перекраска по итогу: без вспышек и серии. heard — midi услышанной ноты (для «Не та: слышу…»). */
  function mark(idx, state, { quiet = false, heard = null } = {}) {
    const e = tl.events[idx]; if (dead || !e) return;
    const prev = states.get(idx) ?? null, t = env.now();
    if (!state) { states.delete(idx); since.delete(idx); } else if (state !== prev) { states.set(idx, state); if (quiet) since.delete(idx); else since.set(idx, t); }
    if (state && !quiet && state !== prev) {
      const n = state === 'hit' ? streak.hit() : (streak.wrong(), null);
      if (state !== 'miss') flash = { tone: state === 'hit' ? 'ok' : 'no', idx, t, text: state === 'wrong' ? heardText(heard, e.midis) : '', spot: state === 'wrong' && heard != null ? heardSpot(heard, e.sf[0], frets) : null };
      if (n) { if (!env.calm) runNum.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 600, easing: 'ease-out' }); onStreak?.(n); }
    }
    paintScore(); wake(state === 'miss' ? VIEW_MS : learnOn ? PLATE_MS : FLASH_MS);
  }
  function tag(idx, kind) { if (dead) return; if (kind) tags.set(idx, { kind, t: env.now() }); else tags.delete(idx); wake(kind ? TAG_MS : 0); }
  function wait(idx) { if (dead) return; waitIdx = idx; paintTargets(); wake(); }
  /** Большой гриф (разучивание) или обычный. instant — без роста. */
  function learn(on, { instant = false } = {}) {
    on = Boolean(on); if (dead || on === learnOn) return;
    learnOn = on; setData('view', on ? 'learn' : 'song');
    if (instant || env.calm || !neck) { grow = on ? 1 : 0; growAt = -Infinity; relayout(); draw(); } else { growFrom = grow; growAt = env.now(); wake(GROW_MS); }
    tellLayout();
  }
  function destroy() { if (dead) return; dead = true; env.caf(frame); frame = 0; observer?.disconnect(); el.remove(); }

  setData('view', 'song'); for (const k of ['now', 'next']) setData(k, ''); for (const k of ['hits', 'wrongs', 'misses', 'streak']) setData(k, 0);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null;
  observer?.observe(host);
  resize();
  return { el, legendHost, load, update, mark, tag, wait, learn, phase(text) { phaseEl.textContent = text; }, resize, layout: () => ({ ...(L ?? {}), grow }), destroy };
}
