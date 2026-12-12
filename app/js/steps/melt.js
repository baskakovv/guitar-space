// Шаг melt «Растопи лёд»: на льдине цель (номер струны, сольфеджио или цветное пятно ноты), верная нота топит льдину,
// ёлка постепенно оттаивает; после всех раундов — ёлка в огоньках и реплика meltDone.
import { h } from '../ui/screens.js';
import { s } from '../ui/visuals/svg.js';
import { renderFretboard } from '../ui/visuals/fretboard.js';
import { freqToMidi, sfToMidi, parseSF, midiToName } from '../core/notes.js';
import { createMelt, meltLeftFinger } from './melt-logic.js';
import { ensureMic, micOk, listen, voiceTalking, createManual } from './mic-util.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DAD = 'Льдинка показывает, какую ноту сыграть. Верная нота растапливает лёд, и ёлка оживает. Если на льдинке цветное пятно, это цвет ноты.';

function floeSvg() {
  const svg = s('svg', { viewBox: '0 0 300 260' });
  svg.append(
    s('path', { d: 'M40 150 L70 70 L150 30 L240 60 L275 140 L235 220 L140 238 L70 214 Z', fill: '#d6f3ff', stroke: '#ffffff', 'stroke-width': 8, 'stroke-linejoin': 'round' }),
    s('path', { d: 'M70 70 L150 30 L170 90 L110 130 Z', fill: '#ffffff', opacity: .55 }),
    s('path', { d: 'M150 30 L240 60 L205 110 L170 90 Z', fill: '#a9e3fb', opacity: .6 }),
    s('path', { d: 'M110 130 L170 90 L205 110 L235 220 L140 238 L70 214 Z', fill: '#bfe9fa', opacity: .35 }),
    s('path', { class: 'mt-crack', d: 'M150 40 L138 100 L168 140 L150 200 L162 232' }),
    s('path', { class: 'mt-crack', d: 'M138 100 L90 120 M168 140 L222 150' }));
  return svg;
}

function treeSvg() {
  const svg = s('svg', { class: 'mt-tree', viewBox: '0 0 260 420' });
  const tiers = ['M130 40 L205 150 L55 150 Z', 'M130 105 L225 230 L35 230 Z', 'M130 180 L245 320 L15 320 Z'];
  const tree = s('g', {});
  tree.append(s('rect', { x: 112, y: 318, width: 36, height: 70, rx: 6, fill: '#7a4a28' }));
  tiers.forEach((d) => tree.append(s('path', { d, fill: '#2f9e5b', stroke: '#1d6b3c', 'stroke-width': 5, 'stroke-linejoin': 'round' })));
  tree.append(s('path', { d: 'M130 18 l8 18 19 3 -14 13 4 19 -17 -9 -17 9 4 -19 -14 -13 19 -3 z', fill: '#ffd60a', stroke: '#ffb21e', 'stroke-width': 3 }));
  const lights = s('g', { class: 'mt-lights' });
  [[130, 90, '#ff4d4d'], [105, 130, '#ffd60a'], [158, 138, '#4cc9f0'], [85, 200, '#ff9f1c'], [130, 190, '#9b5de5'], [178, 205, '#ff4d4d'], [60, 290, '#4cc9f0'], [112, 275, '#ffd60a'], [165, 285, '#3ddc84'], [205, 300, '#ff9f1c']]
    .forEach(([cx, cy, f], i) => lights.append(s('circle', { cx, cy, r: 8, fill: f, style: `animation-delay:${(i % 5) * 0.18}s` })));
  // ледяная корка: те же силуэты, прозрачность убывает с каждым раундом
  const ice = s('g', { class: 'mt-ice' });
  tiers.forEach((d) => ice.append(s('path', { d, fill: '#d6f3ff', stroke: '#ffffff', 'stroke-width': 6, 'stroke-linejoin': 'round' })));
  ice.append(s('rect', { x: 112, y: 318, width: 36, height: 70, rx: 6, fill: '#bfe9fa' }), s('path', { d: 'M130 40 L168 96 L130 100 Z M130 105 L180 168 L130 172 Z', fill: '#fff', opacity: .55 }));
  svg.append(tree, lights, ice);
  svg._ice = ice;
  return svg;
}

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const { targets, rounds } = step;
  const label = step.label ?? 'string';
  const melt = createMelt({ targets, rounds });
  ui.layout('wide');
  ui.pose('explain');
  ui.showDadTip(step.dad ?? DAD);
  ensureMic(app);

  // ---------- сцена ----------
  const scene = h('div', { class: 'mt' }, h('div', { class: 'mt-shade' }));
  const count = h('div', { class: 'mt-count' });
  const floeBox = h('div', { class: 'mt-floe-box' });
  const floeHost = h('div', { class: 'mt-floe' });
  const fbHost = h('div', { class: 'mt-fb', hidden: true });
  floeBox.append(floeHost, fbHost);
  const tree = treeSvg();
  const treeBox = h('div', { class: 'mt-tree-box' }, tree);
  const manual = createManual({ label: 'Получилось ✓', onClick: () => feedMidi(sfToMidi(melt.current())) });
  const ctl = h('div', { class: 'mt-ctl' }, manual.el);
  scene.append(count, floeBox, treeBox, ctl);
  stage.append(scene);
  let fb = null;
  ui.onCancel(() => { fb?.destroy(); scene.remove(); });
  if (!micOk(app)) { manual.show(); manual.note(true); }

  const dots = [];
  for (let i = 0; i < rounds; i++) { const d = h('span', {}, '❄️'); dots.push(d); count.append(d); }
  const paintCount = () => dots.forEach((d, i) => { const off = i < melt.done(); d.textContent = off ? '💧' : '❄️'; d.className = off ? 'off' : ''; });
  const setIce = () => { tree._ice.style.opacity = String(Math.max(0, 1 - melt.done() / rounds)); };

  let saidFretted = false;
  function showTarget() {
    const sf = melt.current();
    const { string, fret } = parseSF(sf);
    const midi = sfToMidi(sf);
    const nm = midiToName(midi);
    const f = floeSvg();
    const lab = h('div', { class: 'mt-floe-label' });
    if (label === 'color') lab.append(h('div', { class: 'mt-blob', style: { background: nm.color } }));
    else if (label === 'notes') { lab.classList.add('word'); lab.textContent = nm.solfege; }
    else lab.textContent = String(string);
    floeHost.replaceChildren(f, lab);
    floeHost.className = 'mt-floe appear';
    // нота с ладом: показываем, куда прижать и каким пальцем левой руки
    const finger = meltLeftFinger(sf);
    fbHost.hidden = !(fret > 0);
    fb?.destroy(); fb = null;
    if (fret > 0) {
      fb = renderFretboard(fbHost, { frets: 4, labels: 'none', compact: true, namePill: false, marks: [{ sf, finger }] });
      if (!saidFretted && common.melt?.fretted) { saidFretted = true; ui.say(common.melt.fretted); }
    }
  }
  function drops(host, n = 6) {
    for (let i = 0; i < n; i++) {
      const d = h('div', { class: 'mt-drop', style: { left: `${20 + Math.random() * 60}%`, top: `${25 + Math.random() * 30}%`, animationDelay: `${i * 0.07}s` } });
      host.append(d); setTimeout(() => d.remove(), 1200);
    }
  }

  let busy = false, finished = null;
  const done = new Promise((r) => { finished = r; });
  function feedMidi(midi) {
    if (busy || melt.isDone()) return;
    const r = melt.feed(midi);
    if (r === 'wrong') {
      floeHost.classList.remove('shake'); void floeHost.offsetWidth; floeHost.classList.add('shake');
    } else if (r === 'melt') {
      busy = true;
      app.audio.synth.chime('melt');
      floeHost.className = 'mt-floe melting';
      drops(floeHost);
      paintCount(); setIce();
      ui.later(760, () => {
        if (melt.isDone()) { floeHost.replaceChildren(); fbHost.hidden = true; finished(); return; }
        showTarget(); busy = false;
      });
    }
  }
  listen(app, ui, 'onset', (ev) => {
    if (!(ev.freq > 0) || voiceTalking(app)) return;
    feedMidi(Math.round(freqToMidi(ev.freq)));
  });

  paintCount(); setIce();
  await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };
  ui.pose('guitar');
  showTarget();
  await done;
  if (!ui.alive()) return { score: null };

  // ---------- ёлка оттаяла ----------
  tree.classList.add('thawed');
  drops(treeBox, 10);
  app.audio.synth.chime('star');
  ui.pose('celebrate');
  await ui.say(pick(common.meltDone), 'celebrate');
  const score = melt.score();
  await ui.setNext();
  return { score };
}
