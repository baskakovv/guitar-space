// Шаг meteors «Метеориты»: ноты падают на корабль, верная нота сбивает свой метеорит. Логика — core/meteors.js.
import { h } from '../ui/screens.js';
import { renderFretboard } from '../ui/visuals/fretboard.js';
import { renderStaff } from '../ui/staff.js';
import { createMeteors } from '../core/meteors.js';
import { parseSF, sfToMidi, midiToName } from '../core/notes.js';
import { skillId, hintFor } from '../core/skills.js';
import { meltMarks, meltFrets } from './melt-logic.js';
import { practiced } from './practice.js';
import { ensureMic, micOk, listen, voiceTalking, createManual } from './mic-util.js';

const IDLE_MS = 15000;
const DAD = 'Метеорит показывает ноту. Если сыграть её на гитаре, он лопнет. Упавший вернётся помедленнее, жизней здесь нет. Гриф внизу подсказывает, где нота; когда она запомнилась, подсказка исчезает.';

function face(sf, label) {
  const midi = sfToMidi(sf), n = midiToName(midi), { string, fret } = parseSF(sf);
  if (label === 'staff') return h('div', { class: 'me-card' }, renderStaff(midi));
  if (label === 'color') return h('div', { class: 'me-color', style: { background: n.color } });
  if (label === 'string') return h('div', { class: 'me-name' }, String(string), h('small', {}, fret ? `лад ${fret}` : 'струна'));
  return h('div', { class: 'me-name' }, n.solfege);
}

export async function run(stage, step, app, ui) {
  const common = app.content.common, L = common.meteorLines;
  const game = createMeteors({ targets: step.targets, rounds: step.rounds, fallMs: step.fallSec * 1000, seed: Math.floor(Math.random() * 1e6) });
  ui.layout('wide'); ui.pose('guitar'); ui.showDadTip(step.dad ?? DAD);
  ensureMic(app);

  const sky = h('div', { class: 'me-sky' }), count = h('div', { class: 'me-count' }), fbHost = h('div', { class: 'me-fb' });
  let shotByHand = false;
  const manual = createManual({ app, ui, onClick: () => { shotByHand = true; const m = game.hitLowest(performance.now()); if (m) boom(m); } });
  stage.append(h('div', { class: 'me' }, sky, count, fbHost, h('div', { class: 'pl-ctl' }, manual.el)));
  const fb = renderFretboard(fbHost, { frets: meltFrets(step.targets), labels: 'none', compact: true, namePill: false, neckOnly: true });
  if (!micOk(app)) { manual.show(); manual.note(true); }

  const rocks = new Map(), wrongs = new Map(); // id метеорита → узел; id → промахов
  let raf = 0, last = 0, shown = '', toldFall = false, idleT = 0, finish = null;
  const finished = new Promise((r) => { finish = r; });
  const paintCount = () => { const v = game.view(); count.textContent = `💥 ${v.done} из ${v.rounds}`; };
  const armIdle = () => { clearTimeout(idleT); idleT = ui.later(IDLE_MS, () => { if (!micOk(app)) manual.show(); ui.idleHint(); armIdle(); }); };
  const remember = (m, ok) => practiced(app, skillId.note(m.sf), ok);

  function boom(m) {
    const el = rocks.get(m.id); rocks.delete(m.id);
    if (el) { el.dataset.boom = '1'; el.classList.add('boom'); setTimeout(() => el.remove(), 520); }
    app.audio.synth.chime('success');
    if (m.clean) remember(m, true);
    paintCount(); armIdle();
  }
  function frame(t) {
    if (!ui.alive()) return;
    if (last && t - last > 500) { game.pause(last); game.resume(t); } // вкладка спала: метеориты ждали
    last = t;
    const { born, fallen } = game.tick(t);
    for (const m of born) { const el = h('div', { class: 'me-rock', 'data-sf': m.sf }, h('div', { class: 'me-tail' }), h('div', { class: 'me-stone' }), face(m.sf, step.label)); el.dataset.sf = m.sf; el.style.left = `${8 + m.lane * 23}%`; rocks.set(m.id, el); sky.append(el); }
    for (const m of fallen) {
      const el = rocks.get(m.id); rocks.delete(m.id); if (el) { el.dataset.boom = '1'; el.classList.add('fell'); setTimeout(() => el.remove(), 600); }
      remember(m, false);
      if (!toldFall) { toldFall = true; ui.say(L.fell, 'oops'); }
    }
    const v = game.view(); let low = null;
    for (const m of v.active) { const el = rocks.get(m.id); if (el) el.style.top = `${(m.y * 100).toFixed(2)}%`; if (!low || m.y > low.y) low = m; }
    for (const [id, el] of rocks) el.classList.toggle('low', id === low?.id);
    const key = low ? `${low.id}:${wrongs.get(low.id) ?? 0}:${low.falls}` : '';
    if (key !== shown) { shown = key; fb.setMarks(low ? meltMarks(low.sf, hintFor(app.progress.get().skills, skillId.note(low.sf)), low.falls ? 2 : wrongs.get(low.id) ?? 0) : []); }
    if (fallen.length) paintCount();
    if (v.finished) return finish();
    raf = requestAnimationFrame(frame);
  }
  ui.onCancel(() => { cancelAnimationFrame(raf); clearTimeout(idleT); fb.destroy(); });
  ui.onExplain({ pause() { game.pause(last || performance.now()); clearTimeout(idleT); }, resume() { last = performance.now(); game.resume(last); armIdle(); } });
  listen(app, ui, 'onset', (ev) => {
    if (!(ev.freq > 0) || voiceTalking(app)) return;
    const r = game.feed(ev.freq, performance.now());
    if (r.hit) boom(r.hit);
    else if (r.wrong) { const n = (wrongs.get(r.wrong.id) ?? 0) + 1; wrongs.set(r.wrong.id, n); if (n === 1) remember(r.wrong, false); const el = rocks.get(r.wrong.id); if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); } armIdle(); }
  }, () => game.view().active.map((m) => sfToMidi(m.sf)));

  paintCount();
  await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };
  ui.pose('guitar'); armIdle();
  raf = requestAnimationFrame(frame);
  await finished;
  clearTimeout(idleT); manual.hide();
  if (!ui.alive()) return { score: null };
  app.audio.synth.chime('star');
  await ui.say(L.done, 'celebrate');
  await ui.setNext();
  return { score: shotByHand || !micOk(app) ? null : game.score() };
}
