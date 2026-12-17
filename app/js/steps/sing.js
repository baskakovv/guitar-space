// Шаг sing «Голос-ракета»: гитара играет ноту, ребёнок её поёт, ракета поднимается к звезде. Логика — core/sing.js.
import { h } from '../ui/screens.js';
import { createSing } from '../core/sing.js';
import { sfToMidi, midiToName } from '../core/notes.js';
import { ensureMic, micOk, listen, voiceTalking, muteFor, micTime, createManual } from './mic-util.js';

const SAMPLE_MS = 1100; // образец и его хвост: микрофон в это время глух
const LOWEST = 0.34;    // спел как смог — урок всё равно пройден
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export async function run(stage, step, app, ui) {
  const common = app.content.common, L = common.singLines;
  const midis = step.notes.map(sfToMidi), lo = Math.min(...midis), hi = Math.max(...midis);
  const game = createSing({ midis });
  ui.layout('wide'); ui.pose('guitar');
  ui.showDadTip(step.dad ?? `Поём вместе: гитара играет ноту, голос тянет её на «а» или называет по имени. Ракета показывает, выше или ниже брать. Октава не важна, папе можно петь ниже.${step.rated ? '' : ' Оценки за пение здесь нет.'}`);
  ensureMic(app);

  const yOf = (midi) => (hi === lo ? 46 : 74 - ((midi - lo) / (hi - lo)) * 54); // % сверху: выше нота — выше звезда
  const xOf = (i) => 20 + (midis.length > 1 ? (i / (midis.length - 1)) * 66 : 33);
  const stars = step.notes.map((sf, i) => {
    const n = midiToName(midis[i]);
    const el = h('div', { class: 'si-note', style: { left: `${xOf(i)}%`, top: `${yOf(midis[i])}%` } }, h('div', { class: 'si-ring' }), h('div', { class: 'si-star' }, '★'), h('div', { class: 'si-name' }, n.solfege));
    el.style.setProperty('--c', n.color); el.dataset.sf = sf; el.dataset.now = '';
    return el;
  });
  const ship = h('div', { class: 'si-ship' }, '🚀'), arrow = h('div', { class: 'si-arrow' });
  const again = h('button', { class: 'btn btn-teal', onclick: () => { if (listening) sample(); } }, '🔊 Ещё раз ноту');
  let release = null, listening = false, finish = null;
  const manual = createManual({ app, ui, label: 'Спели ✓', onClick: () => release?.() });
  stage.append(h('div', { class: 'si' }, h('div', { class: 'si-sky' }, ...stars, ship), arrow, h('div', { class: 'pl-ctl' }, again, manual.el)));

  const place = (i, height = -3) => { ship.style.left = `${xOf(i) - 9}%`; ship.style.top = `${Math.min(88, Math.max(4, yOf(midis[i]) - height * 5))}%`; };
  place(0);
  async function sample() {
    const i = game.current()?.idx; if (i === undefined) return;
    listening = false; muteFor(app, SAMPLE_MS);
    app.audio.synth.pluck(midis[i], app.audio.ctx.currentTime + 0.05, { dur: 0.95 });
    stars[i].classList.add('ring');
    await new Promise((r) => ui.later(SAMPLE_MS, r));
    stars[i].classList.remove('ring');
    game.begin(performance.now()); listening = true;
  }
  function land(i, ok) {
    stars[i].dataset.now = ''; stars[i].classList.add(ok ? 'got' : 'past'); listening = false;
    if (ok) app.audio.synth.chime('success');
    finish?.();
  }
  listen(app, ui, 'note', (ev) => {
    if (!listening || voiceTalking(app) || !micOk(app)) return;
    const i = game.current()?.idx; if (i === undefined) return;
    const r = game.feed(ev.freq, micTime(app, ev));
    place(i, r.height);
    arrow.textContent = r.on ? 'Держи!' : r.height > 0 ? '⬇ Пой пониже' : '⬆ Пой повыше';
    arrow.className = `si-arrow show${r.on ? ' on' : ''}`;
    stars[i].style.setProperty('--p', String(r.done ? 1 : game.current()?.progress ?? 1));
    if (r.done) land(i, true);
  });
  let raf = 0;
  const watch = () => { if (!ui.alive()) return; const i = game.current()?.idx; if (listening && micOk(app) && i !== undefined && !app.explainPaused && game.tick(performance.now()).gaveUp) land(i, false); raf = requestAnimationFrame(watch); };
  ui.onCancel(() => { cancelAnimationFrame(raf); app.audio.synth.cancel?.(); });
  ui.onExplain({ pause() { listening = false; }, resume() { if (game.current() && started) sample(); } });

  let started = false;
  await ui.say(step.prompt, 'explain');
  if (!ui.alive()) return { score: null };
  started = true; ui.pose('guitar'); raf = requestAnimationFrame(watch);
  for (let i = 0; i < midis.length; i++) {
    stars[i].dataset.now = '1'; stars[i].classList.add('now'); place(i);
    const landed = new Promise((r) => { finish = r; });
    await sample();
    if (!ui.alive()) return { score: null };
    if (!micOk(app)) { // проверить некому: верим
      manual.show(); manual.note(true);
      await new Promise((r) => { release = r; });
      release = null; manual.hide(); game.begin(-Infinity); game.tick(0); land(i, true);
    }
    await landed;
    stars[i].classList.remove('now'); arrow.className = 'si-arrow';
    if (!ui.alive()) return { score: null };
    await new Promise((r) => ui.later(450, r));
  }
  cancelAnimationFrame(raf); again.hidden = true;
  const score = micOk(app) && step.rated ? Math.max(LOWEST, game.result()) : null;
  await ui.say(game.result() >= 0.99 ? L.good : pick(common.praise), 'celebrate');
  if (!ui.alive()) return { score: null };
  await ui.setNext();
  return { score };
}
