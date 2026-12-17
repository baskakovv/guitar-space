// Табулатура-дорожка: рельсы-струны, ноты плывут справа налево к линии «сейчас».
import { midiToName, parseSF, sfToMidi, stringColor } from '../../core/notes.js';
import { stringY, stringWidth, rhythmSyllable, ANIMALS, eventFingers, noteChips } from './geometry.js';
import { s, inkOn } from './svg.js';
import { fingerBadge } from './finger-badge.js';

let uid = 0;

/**
 * createLane(el, {events, beatsPerBar, countInBeats=0, labels:'fingers'|'fret'|'notes'|'animals'|'string', finger?,
 *                 totalBeats?, fit?, compact?, rows?, syllables?})
 *  → {update(beatNow), mark(idx, 'hit'|'wrong'|'miss'|null), destroy()}
 * Дорожка упражнений и показов; песня играется на сцене (js/ui/scene). fit — статичный кусок (всё помещается); compact — узкая дорожка для пульта упражнения;
 * rows — какие струны рисовать (по возрастанию), по умолчанию все 6 (неиспользуемые тоньше и тусклее).
 * 'fingers' — как настоящая табулатура: номер лада в кружке, плюс подсказки: правый палец p/i/m/a над нотой, левый 1–4 слева (только с ладом); finger — карта пальцев.
 */
export function createLane(el, { events, beatsPerBar, countInBeats = 0, labels = 'fingers', finger, totalBeats, fit = false, compact = false, rows, syllables = true }) {
  const id = `ln${++uid}`;
  const NOW_X = compact ? 168 : 250, CLIP_X = compact ? 64 : 70;
  const rowList = (rows ?? [1, 2, 3, 4, 5, 6]).slice().sort((a, b) => a - b);
  const chipsOn = labels === 'fingers' && !compact;
  const six = rowList.length >= 6;
  const R = compact ? 17 : six ? 19 : 21;
  const rowGap = compact ? 32 : six ? 36 : 52;
  const TOP = (compact ? 28 : 40) + (chipsOn ? 24 : 0);
  const BOT = TOP + (rowList.length - 1) * rowGap;
  const SYL_Y = BOT + (compact ? 50 : six ? 52 : 66);
  const VB_H = syllables ? SYL_Y + 16 : BOT + (compact ? 26 : 40);
  const VB_W = compact ? 640 : 1000;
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
  wrap.append(svg);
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
    if (!compact && k < nBars) world.append(s('text', { class: 'lane-barnum', x: px(b) + 10, y: 24, text: `такт ${k + 1}` }));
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
        s('text', { class: `lane-note-text${txt.length > 3 ? ' xs' : txt.length > 2 ? ' sm' : ''}`, y: txt.length > 2 ? 8 : 9, fill: inkOn(color), text: txt }),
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
  badges.append(s('rect', { x: 0, y: TOP - 30, width: CLIP_X - 8, height: BOT - TOP + 60, rx: 18, fill: 'rgba(10,16,48,.9)' }));
  for (const n of rowList) {
    const col = stringColor(n);
    badges.append(s('circle', { cx: 28, cy: railY(n), r: 18, fill: col, stroke: '#fff', 'stroke-width': 3 }),
      s('text', { class: 'lane-badge-text', x: 28, y: railY(n) + 9, fill: inkOn(col), text: n }));
  }
  svg.append(badges);
  let beatNow = -Infinity, lastSig = '', lastBeatInt = NaN, dead = false;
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
    }
  }

  function mark(idx, state) {
    const g = noteEls[idx];
    if (!g) return;
    if (state) g.dataset.state = state; else delete g.dataset.state;
  }

  el.replaceChildren(wrap);
  if (!fit) update(-0.01);
  return { update, mark, destroy() { dead = true; wrap.remove(); }, get beatNow() { return beatNow; }, count: evs.length };
}
