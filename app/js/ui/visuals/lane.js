// Табулатура-дорожка: рельсы-струны, ноты плывут справа налево к линии «сейчас».
import { midiToName, parseSF, sfToMidi, stringColor } from '../../core/notes.js';
import { stringY, stringWidth, rhythmSyllable, ANIMALS, clampTagX, eventFingers, noteChips } from './geometry.js';
import { s, inkOn } from './svg.js';
import { fingerBadge } from './finger-badge.js';
import { createStreak, createMissTracker } from './lane-fx.js';

let uid = 0;

/**
 * createLane(el, {events, beatsPerBar, countInBeats=0, labels:'fingers'|'fret'|'notes'|'animals'|'string', finger?,
 *                 totalBeats?, fit?, compact?, rows?, tags?, count?, countLabels?, firstBarNo?, fx?})
 *  → {update(beatNow), mark(idx, 'hit'|'wrong'|'miss'|null), tag(idx, 'early'|'ok'|'late'|null), destroy()}
 * fx — вспышки попаданий и серия «N подряд» (только дорожка песни); fit — статичный кусок (всё помещается); compact — узкая дорожка для пульта упражнения;
 * rows — какие струны рисовать (по возрастанию), по умолчанию все 6 (неиспользуемые тоньше и тусклее).
 * 'fingers' — как настоящая табулатура: номер лада в кружке, плюс подсказки: правый палец p/i/m/a над нотой, левый 1–4 слева (только с ладом); finger — карта пальцев.
 * tags — над дорожкой место для тихих меток «рано / вовремя / поздно» (tag); count:false — не рисовать цифры счёта (ждущий режим).
 * aspect — отношение ширины к высоте места: viewBox шире (не уже базового), высота та же — дорожка заполняет место по высоте.
 * countLabels — цифры счёта по долям (как звучит голосовой отсчёт: в 2/4 «1 2 1 2»); по умолчанию 1, 2, 3…
 */
export function createLane(el, { events, beatsPerBar, countInBeats = 0, labels = 'fingers', finger, totalBeats, fit = false, compact = false, rows, syllables = true, tags = false, count = true, countLabels = null, firstBarNo = 1, fx = false, aspect }) {
  const id = `ln${++uid}`;
  const NOW_X = compact ? 168 : 250, CLIP_X = compact ? 64 : 70;
  const rowList = (rows ?? [1, 2, 3, 4, 5, 6]).slice().sort((a, b) => a - b);
  const chipsOn = labels === 'fingers' && !compact;
  const six = rowList.length >= 6;
  const R = compact ? 17 : six ? 19 : 21;
  const rowGap = compact ? 32 : six ? 36 : 52;
  const TOP = (compact ? 28 : 40) + (tags ? (chipsOn ? 60 : 100) : 0) + (chipsOn ? 24 : 0);
  const BOT = TOP + (rowList.length - 1) * rowGap;
  const SYL_Y = BOT + (compact ? 50 : six ? 52 : 66);
  const VB_H = syllables ? SYL_Y + 16 : BOT + (compact ? 26 : 40);
  // aspect — отношение ширины к высоте места под дорожку: шире viewBox, та же высота (дорожка под подсказкой грифа)
  const VB_W = Math.max(compact ? 640 : 1000, aspect > 0 ? Math.round(VB_H * aspect) : 0);
  const railY = n => TOP + Math.max(0, rowList.indexOf(n)) * rowGap;
  const sfMidi = (e, k) => e.midis?.[k] ?? sfToMidi(e.sf[k]);

  const evs = [...events].sort((a, b) => a.beat - b.beat);
  const used = new Set(evs.flatMap(e => e.sf.map(sf => parseSF(sf).string)));
  const rightKeys = chipsOn ? eventFingers(evs, finger) : [];
  const end = totalBeats ?? Math.max(0, ...evs.map(e => e.beat + e.durBeats));
  const startBeat = fit ? Math.max(0, Math.floor((evs[0]?.beat ?? 0) / beatsPerBar) * beatsPerBar) : 0;
  const ppb = fit ? Math.min(150, (VB_W - CLIP_X - 70) / Math.max(1, end - startBeat)) : (VB_W - NOW_X - 30) / (compact ? 6 : 2 * beatsPerBar);
  const originX = fit ? CLIP_X + 36 - startBeat * ppb : 0;

  const wrap = document.createElement('div');
  wrap.className = compact ? 'lane lane-compact' : 'lane';
  const svg = s('svg', { class: 'lane-svg', viewBox: `0 0 ${VB_W} ${VB_H}`, role: 'img', 'aria-label': 'Табулатура' });
  const countEl = document.createElement('div');
  countEl.className = 'lane-count';
  wrap.append(svg, countEl);
  svg.append(s('defs', {}, s('clipPath', { id: `${id}-clip` }, s('rect', { x: CLIP_X, y: 0, width: VB_W - CLIP_X, height: VB_H }))));

  const rails = s('g', { class: 'lane-rails' });
  for (const n of rowList) {
    const col = stringColor(n), w = stringWidth(n);
    rails.append(...[
      s('line', { class: used.has(n) ? 'rail' : 'rail unused', x1: 8, x2: VB_W - 6, y1: railY(n), y2: railY(n), stroke: col, 'stroke-width': used.has(n) ? w : Math.max(1.5, w * .55), 'stroke-linecap': 'round', opacity: used.has(n) ? .62 : .3 }),
      used.has(n) ? s('line', { x1: 8, x2: VB_W - 6, y1: railY(n) - w * .22, y2: railY(n) - w * .22, stroke: '#fff', 'stroke-opacity': .22, 'stroke-width': Math.max(.8, w * .2) }) : null].filter(Boolean)); // null в append дал бы текст «null»
  }
  svg.append(rails);

  let nowLine = null;
  if (!fit) {
    nowLine = s('g', {},
      s('line', { class: 'lane-nowline', x1: NOW_X, x2: NOW_X, y1: TOP - 20, y2: BOT + 22 }),
      s('path', { d: `M${NOW_X - 13} ${TOP - 34} L${NOW_X + 13} ${TOP - 34} L${NOW_X} ${TOP - 14} Z`, fill: '#ffe27a' }));
    svg.append(nowLine);
  }
  const clipG = s('g', { 'clip-path': `url(#${id}-clip)` });
  const world = s('g', { class: 'lane-world' });
  clipG.append(world);
  svg.append(clipG);
  const px = b => b * ppb + originX;
  const setWorld = beatNow => world.setAttribute('transform', fit ? '' : `translate(${(NOW_X - beatNow * ppb).toFixed(2)} 0)`);

  const nBars = Math.ceil((end - countInBeats) / beatsPerBar);
  for (let k = 0; k <= nBars; k++) {
    const b = countInBeats + k * beatsPerBar;
    world.append(s('line', { class: 'lane-barline', x1: px(b), x2: px(b), y1: TOP - 24, y2: BOT + 24 }));
    if (!compact && k < nBars) world.append(s('text', { class: 'lane-barnum', x: px(b) + 10, y: 24, text: `такт ${firstBarNo + k}` }));
  }

  const noteEls = [], sylEls = [];
  const label = (sf, midi) => {
    const { string, fret } = parseSF(sf);
    switch (labels) {
      case 'notes': return midiToName(midi).solfege;
      case 'animals': return ANIMALS[string].emoji;
      case 'string': return String(string);
      default: return String(fret);
    }
  };
  evs.forEach((e, i) => {
    const g = s('g', { class: 'lane-note', 'data-i': i });
    const x = px(e.beat);
    const ys = e.sf.map(sf => railY(parseSF(sf).string));
    if (ys.length > 1) g.append(s('line', { x1: x, x2: x, y1: Math.min(...ys), y2: Math.max(...ys), stroke: '#fff', 'stroke-opacity': .55, 'stroke-width': 4, 'stroke-linecap': 'round' }));
    e.sf.forEach((sf, k) => {
      const color = midiToName(sfMidi(e, k)).color;
      const txt = label(sf, sfMidi(e, k));
      const chips = chipsOn ? noteChips(e, k, rightKeys[i]) : null;
      const tailW = e.durBeats * ppb - R * 2 - 8;
      const pos = s('g', { transform: `translate(${x} ${ys[k]})` });
      const body = s('g', { class: 'body' });
      if (tailW > 8) body.append(s('rect', { class: 'tail', x: R - 6, y: -8, width: tailW + 6, height: 16, rx: 8, fill: color, opacity: .55 }));
      body.append(
        s('circle', { class: 'ring', r: R + 8, fill: 'none', stroke: '#fff', 'stroke-width': 4 }),
        s('circle', { class: 'dot', r: R, fill: color, stroke: '#fff', 'stroke-width': 3.5 }),
        s('text', { class: `lane-note-text${txt.length > 2 ? ' sm' : ''}`, y: txt.length > 2 ? 8 : 9, fill: inkOn(color), text: txt }),
        s('g', { class: 'check', transform: `translate(${R - 2} ${-R + 2})` },
          s('circle', { r: 12, fill: '#3ddc84', stroke: '#fff', 'stroke-width': 3 }),
          s('path', { d: 'M-5.5 0.5 L-1.5 4.5 L6 -4', fill: 'none', stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })),
        // ✕ у неверной ноты: «до» и так красная, без значка неверную ноту не отличить
        s('g', { class: 'cross', transform: `translate(${R - 2} ${-R + 2})` },
          s('circle', { r: 12, fill: '#c81e3c', stroke: '#fff', 'stroke-width': 3 }),
          s('path', { d: 'M-4.5 -4.5 L4.5 4.5 M4.5 -4.5 L-4.5 4.5', stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round' })));
      pos.append(body);
      if (chips) {
        const cg = s('g', { class: 'chips' });
        if (chips.right) cg.append(s('g', { transform: `translate(0 ${-R - 10})` }, s('g', { class: 'chip chip-r' }, fingerBadge(chips.right, { r: 12, fontSize: 18, strokeW: 2.5 }))));
        if (chips.left) cg.append(s('g', { transform: `translate(${-R - 12} 0)` }, s('g', { class: 'chip chip-l' }, fingerBadge(chips.left, { r: 11, fontSize: 17, strokeW: 2.5 }))));
        pos.append(cg);
      }
      g.append(pos);
    });
    if (syllables) { const t = s('text', { class: 'lane-syl', x, y: SYL_Y, text: e.syl ?? rhythmSyllable(e.durBeats) }); g.append(t); sylEls.push({ t, beat: e.beat }); }
    world.append(g);
    noteEls.push(g);
  });

  const badges = s('g', { class: 'lane-badges' });
  const badgeEls = new Map(); // струна → кружок с номером (вспыхивает при попадании)
  badges.append(s('rect', { x: 0, y: TOP - 30, width: CLIP_X - 8, height: BOT - TOP + 60, rx: 18, fill: 'rgba(10,16,48,.9)' }));
  for (const n of rowList) {
    const col = stringColor(n);
    const bc = s('circle', { cx: 28, cy: railY(n), r: 18, fill: col, stroke: '#fff', 'stroke-width': 3, style: 'transform-box: fill-box; transform-origin: center' });
    badgeEls.set(n, { el: bc, col });
    badges.append(bc,
      s('text', { class: 'lane-badge-text', x: 28, y: railY(n) + 9, fill: inkOn(col), text: n }));
  }
  svg.append(badges);
  // Вспышки попаданий: кольцо у линии «сейчас», плашка серии. Слой поверх дорожки, без обрезки; элементы живут ≤ 1 с
  const fxLayer = s('g', { class: 'lane-fx' });
  svg.append(fxLayer);
  const streak = createStreak(), missTracker = createMissTracker(), states = new Map();
  const fxGone = (el, ms) => setTimeout(() => el.remove(), ms);
  function hitFx(idx) {
    const e = evs[idx];
    const string = parseSF(e.sf[0]).string;
    if (!fit) {
      const ring = s('circle', { class: 'lane-fx-ring', cx: NOW_X, cy: railY(string), r: R + 4, fill: 'none', stroke: '#3ddc84', 'stroke-width': 7, style: 'transform-box: fill-box; transform-origin: center' });
      fxLayer.append(ring);
      ring.animate?.([{ transform: 'scale(1)', opacity: .95 }, { transform: 'scale(2.4)', opacity: 0 }], { duration: 500, easing: 'ease-out', fill: 'forwards' });
      fxGone(ring, 550);
    }
    const b = badgeEls.get(string);
    b?.el.animate?.([{ transform: 'scale(1)', fill: b.col }, { transform: 'scale(1.3)', fill: '#3ddc84', offset: .35 }, { transform: 'scale(1)', fill: b.col }], { duration: 500, easing: 'ease-out' });
    const n = streak.hit();
    if (n) {
      const t = s('text', { class: 'lane-streak', x: fit ? VB_W / 2 : NOW_X + 230, y: Math.max(44, TOP - 70), text: `${n} подряд! 🔥` });
      fxLayer.append(t);
      t.animate?.([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)', offset: .2 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: 1000, fill: 'forwards' });
      fxGone(t, 1050);
    }
  }

  let beatNow = -Infinity, lastSig = '', lastBeatInt = NaN, lastCount = 0, dead = false;
  setWorld(0);

  function applyStates(b) {
    let started = -1;
    for (let i = 0; i < evs.length; i++) { if (evs[i].beat <= b + 0.02) started = i; else break; }
    const nowActive = started >= 0 && b < evs[started].beat + Math.min(evs[started].durBeats, 0.6);
    const sig = `${started}:${nowActive}`;
    if (sig === lastSig) return;
    lastSig = sig;
    noteEls.forEach((g, i) => {
      g.classList.toggle('past', i < started || (i === started && !nowActive));
      g.classList.toggle('now', i === started && nowActive);
      g.classList.toggle('next', i === started + 1);
    });
  }

  function update(b) {
    if (dead) return;
    beatNow = b;
    if (!fit) setWorld(b);
    applyStates(b);
    if (fx && !fit) for (const i of missTracker.since(evs, states, b, 1)) { void i; streak.miss(); } // нота уплыла без звука — серия заново
    if (!fit) for (const y of sylEls) { // слог у левого края гаснет целиком, а не обрезается до палочки
      const sx = NOW_X + (y.beat - b) * ppb, o = Math.max(0, Math.min(1, (sx - CLIP_X - 14) / 30));
      if (o !== y.o) { y.o = o; y.t.setAttribute('opacity', o); }
    }
    if (!fit) {
      const bi = Math.floor(b);
      if (bi !== lastBeatInt && b >= 0) {
        lastBeatInt = bi;
        nowLine.firstChild.animate([{ strokeWidth: '14px', opacity: .55 }, { strokeWidth: '4px', opacity: 1 }], { duration: 320, easing: 'ease-out' });
      }
      const inCount = count && countInBeats > 0 && b >= 0 && b < countInBeats;
      if (inCount) {
        const n = Math.floor(b) + 1;
        if (n !== lastCount) {
          lastCount = n;
          countEl.textContent = countLabels?.[n - 1] ?? n;
          countEl.style.opacity = 1;
          countEl.animate([{ transform: 'translateY(-50%) scale(.3)', opacity: 0 }, { transform: 'translateY(-50%) scale(1.08)', opacity: 1, offset: .55 }, { transform: 'translateY(-50%) scale(1)', opacity: 1 }], { duration: 420, easing: 'ease-out' });
        }
      } else if (lastCount) { lastCount = 0; countEl.style.opacity = 0; }
    }
  }

  /** quiet — перекраска по итогу прогона: без вспышек, дрожи и серии. Эффекты — только при смене состояния. */
  function mark(idx, state, { quiet = false } = {}) {
    const g = noteEls[idx];
    if (!g) return;
    const prev = states.get(idx) ?? null;
    g.classList.toggle('fx-quiet', quiet);
    if (state) { g.dataset.state = state; states.set(idx, state); } else { delete g.dataset.state; states.delete(idx); }
    if (!fx || quiet || state === prev) return; // вспышки и серия — только у дорожки песни (fx: true); упражнения перекрашивают ноты целиком
    if (state === 'hit') hitFx(idx);
    else if (state === 'wrong') streak.wrong();
  }

  // Метки «рано / вовремя / поздно»: в слое без обрезки у линии «сейчас», гаснут через ~1,2 с и удаляются
  const TAGS = { early: ['рано', '#ffc266'], ok: ['вовремя', '#7ef0d9'], late: ['поздно', '#ff9bd2'] };
  const tagEls = new Map();
  const tagLayer = s('g', { class: 'lane-tags' });
  svg.append(tagLayer);
  let tagSlot = 0;
  function dropTag(idx) { const t = tagEls.get(idx); if (!t) return; clearTimeout(t.timer); t.el.remove(); tagEls.delete(idx); }
  function tag(idx, kind) {
    dropTag(idx);
    const e = evs[idx];
    if (!e || !TAGS[kind] || fit) return;
    const [word, col] = TAGS[kind];
    const w = word.length * 15 + 12;
    const x = clampTagX(NOW_X + (e.beat - beatNow) * ppb, w, CLIP_X, VB_W);
    const slot = tagSlot++ % (chipsOn ? 2 : 3); // три «места» по высоте: соседние метки не налезают
    const el = s('text', { class: `lane-tag lane-tag-${kind}`, x, y: TOP - (chipsOn ? 60 : 40) - slot * 22, 'text-anchor': 'middle', fill: col, text: word });
    tagLayer.append(el);
    el.animate?.([{ opacity: 1 }, { opacity: 1, offset: .65 }, { opacity: 0 }], { duration: 1200, fill: 'forwards' });
    tagEls.set(idx, { el, timer: setTimeout(() => dropTag(idx), 1250) });
  }

  el.replaceChildren(wrap);
  if (!fit) update(-0.01);
  return { update, mark, tag, destroy() { dead = true; for (const k of [...tagEls.keys()]) dropTag(k); wrap.remove(); }, get beatNow() { return beatNow; }, count: evs.length };
}
