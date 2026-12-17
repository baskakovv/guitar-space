// Шаг melt «Растопи лёд»: на льдине цель (номер струны, сольфеджио или цветное пятно ноты), верная нота топит льдину.
// Ёлка во льду нарисована на фоне Зимней планеты (фон задаёт плеер); поверх — свечение, капли, а в конце фон плавно
// сменяется на оттаявший (winter-thawed.webp), загораются огоньки и летят искры. Нет файла — остаются огоньки и искры.
import { h } from '../ui/screens.js';
import { s } from '../ui/visuals/svg.js';
import { renderFretboard } from '../ui/visuals/fretboard.js';
import { freqToMidi, sfToMidi, parseSF, midiToName } from '../core/notes.js';
import { createMelt, meltMarks, meltBoard, meltFrets } from './melt-logic.js';
import { practiced } from './practice.js';
import { skillId, hintFor } from '../core/skills.js';
import { IMG_W, IMG_H, ICE_BOX, TREE_BOX, coverMap, imageToScreen, treeLightPoints } from './melt-fx.js';
import { kidPlayed } from '../core/match.js';
import { ensureMic, micOk, listen, voiceTalking, createManual } from './mic-util.js';

export const IDLE_MS = 20000;
const THAWED_BG = 'assets/bg/winter-thawed.webp';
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

/** Вид подписи льдинки: поле `label`, значения string|note|color. */
export const meltLabel = (step) => step.label ?? 'string';

export async function run(stage, step, app, ui) {
  const common = app.content.common;
  const { targets, rounds } = step;
  const label = meltLabel(step);
  const melt = createMelt({ targets, rounds });
  ui.layout('wide');
  ui.pose('explain');
  ui.showDadTip(step.dad ?? DAD);
  ensureMic(app);

  // ---------- сцена ----------
  const scene = h('div', { class: 'mt' });
  const fx = h('div', { class: 'mt-fx' }); // слой эффектов в координатах нарисованного фона
  const count = h('div', { class: 'mt-count' });
  const floeBox = h('div', { class: 'mt-floe-box' });
  const floeHost = h('div', { class: 'mt-floe' });
  const fbHost = h('div', { class: 'mt-fb', hidden: true });
  floeBox.append(floeHost);
  // крупный гриф «куда прижать»: если среди целей есть нота с ладом — во всех раундах (у открытой метка у порожка), иначе его нет
  const board = meltBoard(step.targets, step.hints);
  const glow = h('div', { class: 'mt-glow' });
  fx.append(glow);
  const manual = createManual({ app, ui, label: 'Получилось ✓', onClick: () => { const c = melt.current(); if (c) feedMidi(sfToMidi(c)); } });
  const ctl = h('div', { class: 'mt-ctl' }, manual.el);
  scene.append(fx, count, floeBox, fbHost, ctl);
  if (board) scene.classList.add('has-board');
  stage.append(scene);
  let fb = null;

  // положение эффектов: точки картинки 1600×900 → экран при background-size: cover, position: center
  const screenEl = stage.closest('.screen') ?? document.body;
  const placed = []; // {el, pt|box}
  function layoutFx() {
    const sr = screenEl.getBoundingClientRect(), mr = scene.getBoundingClientRect();
    if (!sr.width) return;
    const map = coverMap(IMG_W, IMG_H, sr.width, sr.height);
    const dx = sr.left - mr.left, dy = sr.top - mr.top;
    const at = (pt) => { const p = imageToScreen(pt, map); return { x: p.x + dx, y: p.y + dy }; };
    for (const it of placed) {
      if (it.box) {
        const a = at({ x: it.box.x0, y: it.box.y0 }), b = at({ x: it.box.x1, y: it.box.y1 });
        Object.assign(it.el.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px` });
      } else { const p = at(it.pt); it.el.style.left = `${p.x}px`; it.el.style.top = `${p.y}px`; }
    }
    scene._map = map; scene._dx = dx; scene._dy = dy;
  }
  const place = (el, spec) => { placed.push({ el, ...spec }); fx.append(el); layoutFx(); return el; };
  placed.push({ el: glow, box: ICE_BOX });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(layoutFx) : null;
  ro?.observe(screenEl); ro?.observe(scene);
  requestAnimationFrame(layoutFx);
  ui.onCancel(() => { ro?.disconnect(); fb?.destroy(); scene.remove(); });
  if (!micOk(app)) { manual.show(); manual.note(true); }

  const dots = [];
  for (let i = 0; i < rounds; i++) { const d = h('span', {}, '❄️'); dots.push(d); count.append(d); }
  const paintCount = () => dots.forEach((d, i) => { const off = i < melt.done(); d.textContent = off ? '💧' : '❄️'; d.className = off ? 'off' : ''; });
  // с каждой льдинкой лёд на картинке теплеет: свечение растёт, с блока падают капли
  const setIce = () => { glow.style.opacity = String((melt.done() / rounds) * 0.85); };

  // микрофон «ок», но нота не опознаётся (залепленная нота с ладом, расстройка): через ~20 с и после трёх промахов — только подсказка;
  // «Получилось ✓» ребёнку не показываем, пока микрофон работает (пропуск шага — папин)
  // gen — «поколение» таймера: просроченный вызов (карточка объяснения держала его, льдинка уже растаяла) ничего не делает
  let idleT = 0, wrongs = 0, gen = 0;
  const armIdle = () => {
    clearTimeout(idleT);
    const g = ++gen;
    idleT = ui.later(IDLE_MS, () => { if (g === gen) { if (!micOk(app)) manual.show(); ui.idleHint(); } });
  };
  const stopIdle = () => { clearTimeout(idleT); gen++; };
  // пока открыта карточка «нажми — объясню», отсчёт стоит; после «Понятно» — заново 20 с
  ui.onExplain?.({ pause: stopIdle, resume: () => { if (!busy && !melt.isDone()) armIdle(); } });
  let saidFretted = false;
  // заправка (hints: 'fade'): знакомую ноту ребёнок вспоминает сам, в уроках подсказка всегда полная
  const marksFor = (sf) => meltMarks(sf, step.hints === 'fade' ? hintFor(app.progress.get().skills, skillId.note(sf)) : 0, wrongs);
  function showTarget() {
    wrongs = 0; armIdle();
    const sf = melt.current();
    const { string, fret } = parseSF(sf);
    const midi = sfToMidi(sf);
    const nm = midiToName(midi);
    const f = floeSvg();
    const lab = h('div', { class: 'mt-floe-label' });
    if (label === 'color') lab.append(h('div', { class: 'mt-blob', style: { background: nm.color } }));
    else if (label === 'note') { lab.classList.add('word'); lab.textContent = nm.solfege; }
    else lab.textContent = String(string);
    floeHost.replaceChildren(f, lab);
    floeHost.className = 'mt-floe appear';
    // нота с ладом: показываем, куда прижать и каким пальцем левой руки
    fbHost.hidden = !board;
    if (board) {
      fb ??= renderFretboard(fbHost, { frets: meltFrets(step.targets), labels: 'none', compact: true, namePill: false, neckOnly: true });
      fb.setMarks(marksFor(sf));
    }
    // реплика зовёт смотреть на квадратик — говорим её, только пока он на грифе есть
    if (fret > 0 && !saidFretted && common.melt?.fretted && marksFor(sf)[0]?.finger) { saidFretted = true; ui.say(common.melt.fretted); }
  }
  function drops(host, n = 6) {
    for (let i = 0; i < n; i++) {
      const d = h('div', { class: 'mt-drop', style: { left: `${20 + Math.random() * 60}%`, top: `${25 + Math.random() * 30}%`, animationDelay: `${i * 0.07}s` } });
      host.append(d); setTimeout(() => d.remove(), 1200);
    }
  }
  // капли стекают с ледяного блока на картинке
  function iceDrops(n = 5) {
    for (let i = 0; i < n; i++) {
      const pt = { x: ICE_BOX.x0 + 40 + Math.random() * (ICE_BOX.x1 - ICE_BOX.x0 - 80), y: ICE_BOX.y0 + 120 + Math.random() * (ICE_BOX.y1 - ICE_BOX.y0 - 260) };
      const d = place(h('div', { class: 'mt-drop mt-drop-ice', style: { animationDelay: `${i * 0.12}s` } }), { pt });
      setTimeout(() => { d.remove(); const k = placed.findIndex((x) => x.el === d); if (k >= 0) placed.splice(k, 1); }, 1400);
    }
  }

  let busy = false, finished = null;
  const done = new Promise((r) => { finished = r; });
  function feedMidi(midi) {
    if (busy || melt.isDone()) return;
    const cur = melt.current(), r = melt.feed(midi);
    if (r === 'wrong') {
      floeHost.classList.remove('shake'); void floeHost.offsetWidth; floeHost.classList.add('shake');
      if (++wrongs >= 3 && !micOk(app)) manual.show();
      if (wrongs === 2) fb?.setMarks(marksFor(cur));
    } else if (r === 'melt') {
      busy = true;
      stopIdle();
      practiced(app, skillId.note(cur), wrongs < 2);
      app.audio.synth.chime('melt');
      floeHost.className = 'mt-floe melting';
      drops(floeHost); iceDrops();
      paintCount(); setIce();
      ui.later(760, () => {
        if (melt.isDone()) { floeHost.replaceChildren(); fbHost.hidden = true; finished(); return; }
        showTarget(); busy = false;
      });
    }
  }
  // басы микрофон планшета слышит на октаву выше: цель засчитываем через kidPlayed, как в play
  function feedFreq(freq) {
    if (busy || melt.isDone()) return;
    const cur = melt.current();
    const target = cur ? sfToMidi(cur) : null;
    feedMidi(target != null && kidPlayed(freq, [target]) ? target : Math.round(freqToMidi(freq)));
  }
  listen(app, ui, 'onset', (ev) => {
    if (!(ev.freq > 0) || voiceTalking(app)) return;
    feedFreq(ev.freq);
  }, () => { const sf = melt.current(); return sf ? [sfToMidi(sf)] : null; });

  paintCount(); setIce();
  await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };
  ui.pose('guitar');
  showTarget();
  await done;
  if (!ui.alive()) return { score: null };

  // ---------- ёлка оттаяла ----------
  glow.style.opacity = '1';
  count.style.transition = 'opacity .6s'; count.style.opacity = '0'; // счётчик капель отыграл своё: гаснет и убирается, а не висит серым рядом
  ui.later(700, () => count.remove());
  const fade = ui.crossfadeBg(THAWED_BG, 2500, { keep: true }); // если файла нет, остаются огоньки, свечение и искры поверх нарисованной ёлки
  const cx = (TREE_BOX.x0 + TREE_BOX.x1) / 2, cy = (TREE_BOX.y0 + TREE_BOX.y1) / 2;
  treeLightPoints().forEach((pt, i) => {
    const colors = ['#ff4d4d', '#ffd60a', '#4cc9f0', '#ff9f1c', '#9b5de5', '#3ddc84'];
    const l = place(h('div', { class: 'mt-light', style: { background: colors[i % colors.length], animationDelay: `${(i % 5) * 0.18}s`, transitionDelay: `${0.5 + i * 0.07}s` } }), { pt });
    requestAnimationFrame(() => l.classList.add('on'));
  });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, r = 60 + Math.random() * 90;
    const sp = place(h('div', { class: 'mt-spark', style: { '--dx': `${Math.cos(a) * r}px`, '--dy': `${Math.sin(a) * r - 20}px`, animationDelay: `${(i % 4) * 0.08}s` } }, '✦'), { pt: { x: cx, y: cy } });
    setTimeout(() => sp.remove(), 1800);
  }
  iceDrops(8);
  app.audio.synth.chime('star');
  ui.pose('celebrate');
  // на оттаявшей картинке свои огоньки и звезда: наши огоньки и свечение к концу смены гаснут и убираются, чтобы не лежали вторым слоем
  fade.then((ok) => {
    if (!ok || !ui.alive()) return;
    glow.style.transition = 'opacity .9s'; glow.style.opacity = '0';
    placed.forEach((p) => { if (p.el.classList?.contains('mt-light')) { p.el.style.animation = 'none'; p.el.style.transition = 'opacity .9s'; p.el.style.opacity = '0'; } });
    ui.later(1000, () => placed.forEach((p) => { if (p.el.classList?.contains('mt-light')) p.el.remove(); }));
  });
  await Promise.all([ui.say(pick(common.meltDone), 'celebrate'), fade]);
  const score = melt.score();
  await ui.setNext();
  return { score };
}
