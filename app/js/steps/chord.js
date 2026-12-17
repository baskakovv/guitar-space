// Шаг chord «Лёгкий аккорд»: поставить пальцы, проверить каждую струну, ударить, сменить. Логика — core/chords.js.
import { h } from '../ui/screens.js';
import { renderFretboard } from '../ui/visuals/fretboard.js';
import { EASY_CHORDS, createChordDrill, judgeStrum, chordMidis, ringsLikeStrings } from '../core/chords.js';
import { skillId } from '../core/skills.js';
import { practiced } from './practice.js';
import { sfToMidi } from '../core/notes.js';
import { ensureMic, micOk, listen, voiceTalking, muteFor, createManual } from './mic-util.js';

const RING_MS = 200;   // через столько после удара струны звенят ровно и их можно сравнить
const NEXT_MS = 420;   // пауза после верного, чтобы успеть увидеть
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const PART = { shape: ['🖐', 'Поставь'], strings: ['🎸', 'По одной'], strum: ['💥', 'Ударь'], change: ['🔄', 'Меняй'] };

export async function run(stage, step, app, ui) {
  const common = app.content.common, L = common.chordLines;
  const parts = step.parts, drill = createChordDrill({ chords: step.chords, parts, changes: step.changes });
  ui.layout('wide'); ui.pose('guitar');
  ui.showDadTip(step.dad ?? 'Лёгкий аккорд берём на трёх тонких струнах. Следите, чтобы палец стоял у самого порожка и не задевал соседнюю струну. Если струна глухая, прижмите её вместе.');
  ensureMic(app);

  const chips = parts.map((p) => h('div', { class: 'rt-way', 'data-part': p }, h('span', { class: 'rt-way-ico' }, PART[p][0]), h('span', {}, PART[p][1])));
  const name = h('div', { class: 'ch-name' }), ru = h('div', { class: 'ch-ru' }), dots = h('div', { class: 'ch-dots' }), fbHost = h('div', { class: 'ch-fb' });
  const done = h('button', { class: 'btn btn-gold', hidden: true, onclick: () => { if (open && drill.phase()?.part === 'shape') { drill.next(); moved(true); } } }, 'Поставил ✓');
  const hear = h('button', { class: 'btn btn-teal', onclick: () => { if (open) sound(); } }, '🔊 Послушать');
  const manual = createManual({ app, ui, onClick: () => { if (open) { drill.skip(); moved(true); } } });
  const host = h('div', { class: 'ch' }, h('div', { class: 'rt-ways' }, ...chips), h('div', { class: 'ch-row' }, h('div', { class: 'ch-card' }, name, ru, dots), fbHost), h('div', { class: 'pl-ctl' }, hear, done, manual.el));
  stage.append(host);
  const fb = renderFretboard(fbHost, { frets: 4, labels: 'none', compact: true, namePill: false, neckOnly: true });

  let open = false, wake = null, toldPress = false;
  const marks = (p) => EASY_CHORDS[p.chord].sf.map((sf) => ({ sf, finger: EASY_CHORDS[p.chord].fingers[sf], dim: p.part === 'strings' && sf !== p.sf }));
  function paint(p) {
    Object.assign(host.dataset, { part: p.part, chord: p.chord, sf: p.sf ?? '' });
    name.textContent = p.chord; ru.textContent = EASY_CHORDS[p.chord].name; fb.setMarks(marks(p));
    chips.forEach((c) => c.classList.toggle('on', c.getAttribute('data-part') === p.part));
    dots.replaceChildren(...Array.from({ length: p.count }, (_, i) => h('span', { class: i < p.idx ? 'on' : '' })));
    done.hidden = p.part !== 'shape';
    if (p.part !== 'shape' && !micOk(app)) { manual.show(); manual.note(true); } else manual.hide();
  }
  const setOpen = (on) => { open = on; host.dataset.open = on ? '1' : ''; };
  function sound() {
    const p = drill.phase(); if (!p) return;
    const t = app.audio.ctx.currentTime + 0.05; muteFor(app, 1500);
    chordMidis(p.chord).forEach((m, i) => app.audio.synth.pluck(m, t + i * 0.05, { dur: 1.1 }));
  }
  /** Ответ принят: короткая пауза — и следующее место. */
  function moved(ok) {
    setOpen(false);
    if (ok) { host.classList.add('good'); ui.later(300, () => host.classList.remove('good')); }
    ui.later(NEXT_MS, () => wake?.());
  }
  function react(p, r) {
    if (p.part !== 'shape') practiced(app, skillId.chord(p.chord), r.ok);
    if (r.ok) fb.pluck(Number((p.sf ?? EASY_CHORDS[p.chord].sf[1]).split('-')[0]), 'hit');
    else if (r.wrong === 2 && !toldPress) { toldPress = true; ui.say(L.press, 'think'); }
    if (!r.ok) { host.classList.remove('miss'); void host.offsetWidth; host.classList.add('miss'); }
    if (r.moved) moved(r.ok);
  }
  let checking = false;
  listen(app, ui, 'onset', (ev) => {
    const p = drill.phase();
    if (!open || !p || p.part === 'shape' || checking || voiceTalking(app)) return;
    if (p.part === 'strings') { if (ev.freq > 0) react(p, drill.feed(ev.freq)); return; }
    checking = true; // даём струнам зазвенеть и смотрим, какие ноты слышно
    ui.later(Math.max(0, RING_MS - (performance.now() - (ev.tMs ?? performance.now()))), () => {
      checking = false;
      if (!open || drill.phase() !== p) return;
      const frame = app.mic.frame?.() ?? null;
      if (frame && !ringsLikeStrings(frame, chordMidis(p.chord))) return; // хлопок, стук или голос, а не струны
      react(p, drill.strum(judgeStrum({ frame, freq: ev.freq, chord: p.chord, other: p.other })));
    });
  }, () => { const p = drill.phase(); return !p || p.part === 'shape' ? null : p.part === 'strings' ? [sfToMidi(p.sf)] : chordMidis(p.chord); });
  ui.onCancel(() => { fb.destroy(); app.audio.synth.cancel?.(); });
  let held = false;
  ui.onExplain({ pause() { held = open; setOpen(false); checking = false; }, resume() { if (held) setOpen(true); } });

  await ui.say(step.prompt, 'explain');
  let said = '';
  for (let p = drill.phase(); p; p = drill.phase()) {
    if (!ui.alive()) return { score: null };
    paint(p);
    const turn = p.part === 'change' ? 'change' : `${p.part}:${p.chord}`;
    if (turn !== said) {
      said = turn; ui.pose(p.part === 'shape' ? 'explain' : 'guitar');
      await ui.say(L[p.part]);
      if (!ui.alive()) return { score: null };
      if (p.part === 'shape') sound();
    }
    const moving = new Promise((r) => { wake = r; });
    setOpen(true);
    await moving;
  }
  if (!ui.alive()) return { score: null };
  manual.hide(); hear.hidden = true;
  const score = micOk(app) ? drill.result() : null;
  app.audio.synth.chime('success');
  await ui.say(score === null || score >= 0.7 ? L.good : pick(common.almost), 'celebrate');
  await ui.setNext();
  return { score };
}
