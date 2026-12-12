// Табулатура-дорожка: 6 рельсов-струн, ноты плывут справа налево к линии «сейчас».
import { midiToName, parseSF } from '../../core/notes.js';
import { stringY, stringWidth, rhythmSyllable, ANIMALS } from './geometry.js';
import { s, inkOn } from './svg.js';
import { stringColor } from '../../core/notes.js';

const VB_W = 1000, VB_H = 420;
const NOW_X = 250, CLIP_X = 70;
const TOP = 40, BOT = 322; // рельсы: 1-я = TOP, 6-я = BOT
const SYL_Y = 388;
const R = 21;
const railY = n => stringY(n, BOT + TOP, TOP);

let uid = 0;

export function createLane(el, { events, beatsPerBar, countInBeats = 0, labels = 'fret', totalBeats, fit = false }) {
  const id = `ln${++uid}`;
  const evs = [...events].sort((a, b) => a.beat - b.beat);
  const end = totalBeats ?? Math.max(0, ...evs.map(e => e.beat + e.durBeats));
  const startBeat = fit ? Math.max(0, Math.floor((evs[0]?.beat ?? 0) / beatsPerBar) * beatsPerBar) : 0;
  const ppb = fit ? Math.min(150, (VB_W - CLIP_X - 70) / Math.max(1, end - startBeat)) : (VB_W - NOW_X - 40) / (2 * beatsPerBar);
  const originX = fit ? CLIP_X + 36 - startBeat * ppb : 0; // сдвиг мира в fit-режиме

  const wrap = document.createElement('div');
  wrap.className = 'lane';
  wrap.style.position = 'relative';
  const svg = s('svg', { class: 'lane-svg', viewBox: `0 0 ${VB_W} ${VB_H}`, role: 'img', 'aria-label': 'Табулатура' });
  const countEl = document.createElement('div');
  countEl.className = 'lane-count';
  wrap.append(svg, countEl);

  svg.append(s('defs', {}, s('clipPath', { id: `${id}-clip` }, s('rect', { x: CLIP_X, y: 0, width: VB_W - CLIP_X, height: VB_H }))));

  // рельсы
  const rails = s('g', { class: 'lane-rails' });
  for (let n = 1; n <= 6; n++) {
    const col = stringColor(n);
    rails.append(
      s('line', { x1: 8, x2: VB_W - 6, y1: railY(n), y2: railY(n), stroke: col, 'stroke-width': stringWidth(n), 'stroke-linecap': 'round', opacity: .62 }),
      s('line', { x1: 8, x2: VB_W - 6, y1: railY(n) - stringWidth(n) * .22, y2: railY(n) - stringWidth(n) * .22, stroke: '#fff', 'stroke-opacity': .22, 'stroke-width': Math.max(.8, stringWidth(n) * .2) }));
  }
  svg.append(rails);

  // мир (прокручивается)
  const clipG = s('g', { 'clip-path': `url(#${id}-clip)` });
  const world = s('g', { class: 'lane-world' });
  clipG.append(world);
  svg.append(clipG);
  const px = b => b * ppb + originX;
  const setWorld = beatNow => world.setAttribute('transform', fit ? '' : `translate(${(NOW_X - beatNow * ppb).toFixed(2)} 0)`);

  // такты
  const nBars = Math.ceil((end - countInBeats) / beatsPerBar);
  for (let k = 0; k <= nBars; k++) {
    const b = countInBeats + k * beatsPerBar;
    world.append(s('line', { class: 'lane-barline', x1: px(b), x2: px(b), y1: TOP - 26, y2: BOT + 26 }));
    if (k < nBars) world.append(s('text', { class: 'lane-barnum', x: px(b) + 10, y: 24, text: `такт ${k + 1}` }));
  }

  // ноты
  const noteEls = [];
  const label = (sf, midi) => {
    const { string, fret } = parseSF(sf);
    switch (labels) {
      case 'vn': return string === 1 ? 'в' : string === 3 ? 'н' : String(fret);
      case 'notes': return midiToName(midi).solfege;
      case 'animals': return ANIMALS[string].emoji;
      default: return String(fret);
    }
  };
  evs.forEach((e, i) => {
    const g = s('g', { class: 'lane-note', 'data-i': i });
    const x = px(e.beat);
    const ys = e.sf.map(sf => railY(parseSF(sf).string));
    if (ys.length > 1) g.append(s('line', { x1: x, x2: x, y1: Math.min(...ys), y2: Math.max(...ys), stroke: '#fff', 'stroke-opacity': .55, 'stroke-width': 4, 'stroke-linecap': 'round' }));
    e.sf.forEach((sf, k) => {
      const midi = e.midis?.[k] ?? 0;
      const color = midiToName(midi).color;
      const y = ys[k];
      const tailW = e.durBeats * ppb - R * 2 - 8;
      const pos = s('g', { transform: `translate(${x} ${y})` });
      const body = s('g', { class: 'body', style: `--c:${color}` });
      if (tailW > 8) body.append(s('rect', { class: 'tail', x: R - 6, y: -9, width: tailW + 6, height: 18, rx: 9, fill: color, opacity: .55 }));
      const txt = label(sf, midi);
      body.append(
        s('circle', { class: 'ring', r: R + 8, fill: 'none', stroke: '#fff', 'stroke-width': 4, opacity: .9 }),
        s('circle', { r: R, fill: color, stroke: '#fff', 'stroke-width': 3.5 }),
        s('text', { class: `lane-note-text${txt.length > 2 ? ' sm' : ''}`, y: txt.length > 2 ? 7 : 9, fill: inkOn(color), text: txt }),
        s('path', { class: 'star', d: 'M0 -17 L5 -6 L17 -5 L8 3 L11 15 L0 9 L-11 15 L-8 3 L-17 -5 L-5 -6 Z', transform: `translate(${R - 4} ${-R - 8}) scale(.7)`, fill: '#fff4b8', stroke: '#ffb21e', 'stroke-width': 2 }));
      pos.append(body);
      g.append(pos);
    });
    g.append(s('text', { class: 'lane-syl', x, y: SYL_Y, text: rhythmSyllable(e.durBeats) }));
    world.append(g);
    noteEls.push(g);
  });

  // линия «сейчас» и подписи струн
  let nowLine = null;
  if (!fit) {
    nowLine = s('g', {},
      s('line', { class: 'lane-nowline', x1: NOW_X, x2: NOW_X, y1: TOP - 16, y2: BOT + 20 }),
      s('path', { d: `M${NOW_X - 14} ${TOP - 30} L${NOW_X + 14} ${TOP - 30} L${NOW_X} ${TOP - 10} Z`, fill: '#ffe27a' }));
    svg.append(nowLine);
  }
  const badges = s('g', { class: 'lane-badges' });
  badges.append(s('rect', { x: 0, y: TOP - 30, width: CLIP_X - 8, height: BOT - TOP + 60, rx: 18, fill: 'rgba(10,16,48,.88)' }));
  for (let n = 1; n <= 6; n++) {
    const col = stringColor(n);
    badges.append(s('circle', { cx: 34, cy: railY(n), r: 19, fill: col, stroke: '#fff', 'stroke-width': 3 }),
      s('text', { class: 'lane-badge-text', x: 34, y: railY(n) + 10, fill: inkOn(col), text: n }));
  }
  svg.append(badges);

  // ---- состояние
  let beatNow = -Infinity, lastSig = '', lastBeatInt = NaN, lastCount = 0;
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
    beatNow = b;
    if (!fit) setWorld(b);
    applyStates(b);
    if (!fit) {
      const bi = Math.floor(b);
      if (bi !== lastBeatInt && b >= 0) {
        lastBeatInt = bi;
        nowLine.firstChild.animate([{ strokeWidth: '14px', opacity: .55 }, { strokeWidth: '4px', opacity: 1 }], { duration: 320, easing: 'ease-out' });
      }
      const inCount = countInBeats > 0 && b >= 0 && b < countInBeats;
      if (inCount) {
        const n = Math.floor(b) + 1;
        if (n !== lastCount) {
          lastCount = n;
          countEl.textContent = n;
          countEl.style.opacity = 1;
          countEl.animate([{ transform: 'translateY(-50%) scale(.3)', opacity: 0 }, { transform: 'translateY(-50%) scale(1.08)', opacity: 1, offset: .55 }, { transform: 'translateY(-50%) scale(1)', opacity: 1 }], { duration: 420, easing: 'ease-out' });
        }
      } else if (lastCount) { lastCount = 0; countEl.style.opacity = 0; }
    }
  }

  function mark(idx, state) {
    const g = noteEls[idx];
    if (!g) return;
    g.dataset.state = state;
  }

  el.replaceChildren(wrap);
  if (!fit) update(-0.01);
  return { update, mark, destroy() { wrap.remove(); }, get beatNow() { return beatNow; }, count: evs.length };
}
