// Каюта Аккордия: «Играй нотами» (он прыгает выше или ниже за нотой) и уход — пять названных нот на гитаре.
import { h, registerScreen, showScreen } from './screens.js';
import { midiToName, sfToMidi, parseSF, freqToMidi } from '../core/notes.js';
import { careDone } from '../core/ship.js';
import { knownNotes } from '../store/progress.js';
import { weakest, skillId } from '../core/skills.js';
import { listen, voiceTalking, ensureMic, micOk } from '../steps/mic-util.js';
import { practiced } from '../steps/practice.js';

const GOAL = 5, HINT_AFTER = 2;                    // нот на одно дело; после скольких ошибок показать место ноты
const LOW = 40, HIGH = 76;                         // от открытой шестой до двенадцатого лада первой — высота прыжка
const THINGS = { feed: '🐟', wash: '🫧', sleep: '⭐' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pcOf = (midi) => ((midi % 12) + 12) % 12;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * Игра в каюте. mode: 'play' — свободно; 'feed' | 'wash' | 'sleep' — пять нот по названию, засчитывается раз в день.
 * notes — знакомые ноты ('струна-лад'). go, pause, rnd подменяются в тестах.
 */
export async function cabinGame(el, { mode, notes }, app, { signal, go = showScreen, pause = 650, rnd = Math.random } = {}) {
  const C = app.content.common.cabin, offs = [];
  const alive = () => !signal?.aborted, ui = { alive, onCancel: (f) => offs.push(f) };
  signal?.addEventListener?.('abort', () => offs.splice(0).forEach((f) => f()));
  const name = h('div', { class: 'cab-note' }), hint = h('div', { class: 'cab-hint' }), jar = h('div', { class: 'cab-jar' });
  jar.dataset.got = '0';
  const say = async (line) => { const p = app.akkordiy.say(line); await (app.silent ? Promise.race([p, sleep(Math.min(900, pause))]) : p); };
  const title = mode === 'play' ? 'Играй нотами' : C[mode].title;
  el.append(h('div', { class: 'topbar' }, h('button', { class: 'btn btn-ghost', onclick: () => go('home', { room: 'cabin' }) }, '◀ В каюту'), h('h1', { class: 'screen-title' }, title)), h('div', { class: 'cab-stage' }, name, hint, jar));

  ensureMic(app);
  if (!micOk(app)) { name.textContent = '🎤'; hint.textContent = 'Аккордию нужен микрофон, чтобы услышать гитару.'; app.akkordiy.pose('think'); return { done: false }; }

  const show = (midi) => { const n = midiToName(midi); name.textContent = `${cap(n.solfege)}${n.sharp ? '♯' : ''}`; name.style.color = n.color; };
  const jump = (midi) => app.akkordiy.jump?.(Math.min(1, Math.max(0, (midi - LOW) / (HIGH - LOW))));
  if (mode === 'play') {
    app.akkordiy.pose('wave'); say(C.play);
    let k = 0;
    listen(app, ui, 'onset', (ev) => {
      if (!(ev.freq > 0) || voiceTalking(app)) return;
      const midi = Math.round(freqToMidi(ev.freq)); show(midi); jump(midi);
      app.akkordiy.pose(['celebrate', 'wave', 'guitar'][k++ % 3]);
    });
    return { done: false };
  }

  let want = null, wrong = 0, got = 0, next = null;
  const ask = () => {
    const pool = notes.filter((sf) => pcOf(sfToMidi(sf)) !== (want ? pcOf(sfToMidi(want)) : -1)); // подряд одно и то же не просим
    want = (pool.length ? pool : notes)[Math.floor(rnd() * (pool.length || notes.length))]; wrong = 0;
    show(sfToMidi(want)); hint.textContent = ''; jar.dataset.ask = want;
  };
  listen(app, ui, 'onset', (ev) => {
    if (!want || !(ev.freq > 0) || voiceTalking(app)) return;
    const midi = Math.round(freqToMidi(ev.freq));
    if (pcOf(midi) !== pcOf(sfToMidi(want))) {
      app.akkordiy.pose('think');
      if (++wrong === HINT_AFTER) { const { string, fret } = parseSF(want); practiced(app, skillId.note(want), false); hint.textContent = fret ? `${string} струна, ${fret} лад` : `${string} струна, открытая`; }
      return;
    }
    if (wrong < HINT_AFTER) practiced(app, skillId.note(want), true);
    got++; jar.dataset.got = String(got); jar.append(h('span', { class: 'cab-thing' }, THINGS[mode]));
    app.akkordiy.pose('celebrate'); jump(midi); want = null; next?.();
  }, () => (want ? [sfToMidi(want)] : null));
  app.akkordiy.pose('wave');
  await say(C[mode].ask);
  while (alive() && got < GOAL) {
    const hit = new Promise((r) => { next = r; });
    want = jar.dataset.ask ?? null; ask(); // прошлая нота нужна, чтобы не просить её снова
    await Promise.race([hit, new Promise((r) => offs.push(r))]);
    if (!alive()) return { done: false };
    await sleep(pause);
  }
  if (!alive()) return { done: false };
  app.progress.update((s) => careDone(s, mode, app.today()));
  app.audio.synth.chime('success');
  await say(C[mode].done); await sleep(pause);
  if (alive()) go('home', { room: 'cabin' });
  return { done: true };
}

/** Ноты для ухода: из знакомых, вперёд те, что выходят хуже; без толстых струн — их имена Фёдор ещё не учил. */
export async function careNotes(app) {
  const st = app.progress.get(), lessons = {};
  await Promise.all(Object.keys(st.done ?? {}).map(async (id) => { try { lessons[id] = await app.content.lesson(id); } catch { /* урока больше нет */ } }));
  const taught = Object.values(lessons).flatMap((l) => l.steps ?? []).filter((x) => ['melt', 'meteors'].includes(x.type)).flatMap((x) => x.targets);
  const known = [...new Set([...knownNotes(st, lessons), ...taught])].filter((sf) => parseSF(sf).string <= 3);
  const order = weakest(st.skills ?? {}, known.map(skillId.note), app.today(), 6);
  const picked = known.filter((sf) => order.includes(skillId.note(sf)));
  return picked.length > 1 ? picked : known;
}

let abort = null;
export function registerCabin() {
  registerScreen('cabin', {
    async mount(el, { mode = 'play' } = {}, app) {
      abort = new AbortController(); const { signal } = abort;
      const notes = mode === 'play' ? [] : await careNotes(app);
      if (!signal.aborted) cabinGame(el, { mode, notes }, app, { signal });
    },
    unmount() { abort?.abort(); abort = null; },
  });
}
