// Экран «Шпаргалка» (gramota): три вкладки — пальцы, струны, ноты. Касание называет предмет (и играет струну/ноту).
import { h, registerScreen, showScreen } from './screens.js';
import { renderHand } from './visuals/hand.js';
import { ANIMALS } from './visuals/geometry.js';
import { OPEN_STRINGS, NOTE_COLORS, SOLFEGE, stringColor } from '../core/notes.js';
import { inkOn } from './visuals/svg.js';
import { quizIs } from '../core/quiz-logic.js';
import { explain } from './explain.js';

const NOTES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NOTE_MIDI = { C: 60, D: 62, E: 64, F: 65, G: 67, A: 69, B: 71 };
const NAME = { 1: 'ми', 2: 'си', 3: 'соль', 4: 'ре', 5: 'ля', 6: 'ми' };
const THICK = { 1: 'тонкая', 6: 'толстая' };

let cleanup = [];

function gramotaScreen(el, params, app) {
  const common = app.content.common;
  app.akkordiy.pose('explain');
  const caption = h('div', { class: 'gr-caption', 'aria-live': 'polite' }, 'Нажми на любую картинку');
  const body = h('div', { class: 'gr-body' });
  let tab = params.tab ?? 'fingers', handSide = 'right', view = null;

  // Назвать предмет: текст всегда, голос и звук — кроме тихого режима (?silent=1)
  function name(line, midi) {
    if (!line) return;
    caption.textContent = line.text;
    caption.classList.remove('pop'); void caption.offsetWidth; caption.classList.add('pop');
    if (app.silent) return;
    if (midi != null) { try { app.audio.synth.pluck(midi, app.audio.ctx.currentTime + 0.02); } catch (e) { console.warn(e); } }
    app.akkordiy.say(line);
  }

  const tabs = [['fingers', '🖐 Пальцы'], ['strings', '🎸 Струны'], ['notes', '🎵 Ноты'], ['terms', '📖 Словарик']];
  const tabBtns = tabs.map(([k, label]) => h('button', { class: 'gr-tab', 'data-tab': k, onclick: () => show(k) }, label));

  function drawFingers() {
    const side = h('div', { class: 'gr-side' },
      ['right', 'left'].map((k) => h('button', { class: `gr-sidebtn${handSide === k ? ' on' : ''}`, onclick: () => { handSide = k; show('fingers', true); } }, k === 'right' ? 'Правая рука' : 'Левая рука')),
      handSide === 'left' ? h('button', { class: 'gr-zero', onclick: () => name(common.gramota.open) }, h('span', { class: 'gr-zero-n' }, '0'), h('span', {}, 'открытая струна')) : null);
    const pic = h('div', { class: 'gr-pic' });
    body.replaceChildren(h('div', { class: 'gr-fingers' }, pic, side));
    view = renderHand(pic, { hand: handSide, onFinger: (k) => name(quizIs(common, 'finger', k)) });
  }
  function drawStrings() {
    const cells = [1, 2, 3, 4, 5, 6].map((n) => {
      const c = h('button', { class: 'gr-str', 'data-string': n, onclick: () => name(quizIs(common, 'string', n), OPEN_STRINGS[n - 1].midi) },
        h('span', { class: 'gr-str-n' }, String(n)),
        h('span', { class: 'gr-str-a' }, ANIMALS[n].emoji),
        h('span', { class: 'gr-str-t' }, h('b', {}, NAME[n]), h('small', {}, THICK[n] ? `${THICK[n]}, ${ANIMALS[n].name}` : ANIMALS[n].name)),
        h('span', { class: 'gr-str-l' }, OPEN_STRINGS[n - 1].name[0]));
      c.style.setProperty('--c', stringColor(n));
      c.style.setProperty('--chip-ink', inkOn(stringColor(n)));
      return c;
    });
    body.replaceChildren(h('div', { class: 'gr-strings' }, cells));
    view = null;
  }
  function drawNotes() {
    const plates = NOTES.map((n) => {
      const b = h('button', { class: 'gr-note-plate', 'data-note': n, onclick: () => name(quizIs(common, 'note', n), NOTE_MIDI[n]) },
        h('span', { class: 'gr-note-ru' }, SOLFEGE[n]), h('span', { class: 'gr-note-en' }, n));
      b.style.setProperty('--c', NOTE_COLORS[n]);
      b.style.setProperty('--ink', inkOn(NOTE_COLORS[n]));
      return b;
    });
    body.replaceChildren(h('div', { class: 'gr-notes' }, plates));
    view = null;
  }
  function drawTerms() {
    const terms = [...(app.content.terms ?? [])].sort((a, b) => a.word.localeCompare(b.word, 'ru'));
    body.replaceChildren(h('div', { class: 'gr-terms' }, terms.map((t) => h('button', { class: 'gr-term', 'data-term': t.id, onclick: () => explain(t, { app }) }, t.word))));
    view = null;
  }
  function show(k, quiet = false) {
    view?.destroy?.();
    tab = k;
    tabBtns.forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
    (k === 'strings' ? drawStrings : k === 'notes' ? drawNotes : k === 'terms' ? drawTerms : drawFingers)();
    if (!quiet) { const g = common.gramota[k] ?? common.gramota.start; caption.textContent = g.text; if (!app.silent) app.akkordiy.say(g); }
  }

  el.append(
    h('div', { class: 'topbar gr-top' },
      h('button', { class: 'btn btn-ghost', onclick: () => showScreen('home') }, '◀ Домой'),
      h('div', { class: 'gr-tabs' }, tabBtns)),
    h('div', { class: 'gr' }, body, caption));
  show(tab, true);
  caption.textContent = common.gramota.start.text;
  if (!app.silent) app.akkordiy.say(common.gramota.start);
  cleanup.push(() => view?.destroy?.());
}

export function registerGramota() {
  registerScreen('gramota', { mount: gramotaScreen, unmount() { cleanup.forEach((f) => f()); cleanup = []; } });
}
