// Диспетчер «что показать на сцене»: любой show из урока → DOM. Возвращает {destroy()}.
import { renderStrings } from './visuals/strings.js';
import { renderGuitar } from './visuals/guitar.js';
import { renderHand } from './visuals/hand.js';
import { midiToName, sfToMidi, parseSF } from '../core/notes.js';
import { timeline } from '../core/song.js';
import { parseRhythm } from '../core/rhythm.js';
import { createTrain } from './rhythm-train.js';
import { renderStaff } from './staff.js';
import { h } from './screens.js';

const none = { destroy() {} };

/** Показать реплику из группы common (массив, объект или строка-id части). */
function sayCommon(app, line) {
  if (!line) return;
  app.akkordiy.pose('explain');
  app.akkordiy.say(line);
}

async function safeImport(path) {
  try {
    return await import(path);
  } catch (e) {
    console.warn(`Модуль визуализации ${path} недоступен`, e);
    return null;
  }
}

function sprite(el, show) {
  const img = h('img', { class: 'show-sprite', src: `assets/${show.src}.webp`, alt: '', draggable: 'false' });
  img.addEventListener('error', () => { img.hidden = true; console.warn('Нет картинки', show.src); });
  el.replaceChildren(img);
  return { destroy() { img.remove(); } };
}

function note(el, show) {
  const { string, fret } = parseSF(show.sf);
  const nm = midiToName(sfToMidi(show.sf));
  const card = h('div', { class: 'show-note' },
    h('div', { class: 'note-orb', style: { background: nm.color, boxShadow: `0 0 60px 12px ${nm.color}` } }, nm.solfege),
    h('div', { class: 'note-sub' }, fret === 0 ? `${string}-я струна, открытая` : `${string}-я струна, ${fret}-й лад`));
  el.replaceChildren(card);
  return { destroy() { card.remove(); } };
}

/**
 * renderShow(el, show, app, {compact?}) → {destroy()}. compact — низкая версия для тесной сцены (шаг mistake). Не бросает: при ошибке пишет предупреждение и ничего не рисует.
 * Асинхронные виды (fretboard/tab/exercise) дорисовываются, когда модуль загрузится.
 */
export function renderShow(el, show, app, opts = {}) {
  let dead = false;
  let inner = none;
  const adopt = (r) => { if (dead) r?.destroy?.(); else inner = r ?? none; };
  const holder = h('div', { class: 'show-holder' });
  el.append(holder);
  const parts = app.content?.common?.guitarParts ?? [];
  const stringLines = app.content?.common?.stringNames ?? [];

  try {
    switch (show?.kind) {
      case 'sprite': inner = sprite(holder, show); break;
      case 'guitar':
        inner = renderGuitar(holder, {
          highlight: show.highlight, labels: show.labels === true, // подпись части появляется при нажатии (или сразу у всех при labels:true)
          onPart: (p) => sayCommon(app, parts.find((l) => l.id === `C-guitarParts-${p}`)),
        });
        break;
      case 'strings':
        inner = renderStrings(holder, {
          labels: show.labels, highlight: show.highlight, pulse: show.pulse, compact: Boolean(opts.compact),
          onString: (n) => sayCommon(app, stringLines[n - 1]),
        });
        break;
      case 'hand': inner = renderHand(holder, { hand: show.hand, map: show.map }); break;
      case 'note': inner = note(holder, show); break;
      case 'train': inner = createTrain(parseRhythm(show.pattern, { meter: show.meter })); holder.replaceChildren(h('div', { class: 'show-train' }, inner.el)); break;
      case 'staff': { // ноты на стане, под каждой — имя её цветом
        const cards = show.notes.map((sf) => {
          const midi = sfToMidi(sf), n = midiToName(midi), name = h('div', { class: 'show-staff-name' }, n.solfege);
          name.style.color = n.color;
          return h('div', { class: 'show-staff-card' }, renderStaff(midi), name);
        });
        holder.replaceChildren(h('div', { class: 'show-staff' }, ...cards));
        break;
      }
      case 'title': { // крупное название песни (песенник)
        const t = h('div', { class: 'show-title' }, String(show.text ?? ''));
        holder.replaceChildren(t);
        inner = { destroy() { t.remove(); } };
        break;
      }
      case 'fretboard':
        safeImport('./visuals/fretboard.js').then((m) => {
          if (dead || !m?.renderFretboard) return;
          adopt(m.renderFretboard(holder, show));
        });
        break;
      case 'tab':
        Promise.all([safeImport('./visuals/lane.js'), app.content.song(show.song)]).then(([m, song]) => {
          if (dead || !m?.createLane) return;
          const tl = timeline(song, show.level, { bars: show.bars });
          const lane = m.createLane(holder, { events: tl.events, beatsPerBar: tl.beatsPerBar, countInBeats: 0, labels: show.labels ?? 'fingers', finger: show.finger });
          lane.update?.(0);
          adopt(lane);
        }).catch((e) => console.warn('Табы не показались', e));
        break;
      case 'exercise':
        safeImport('./visuals/exercise-view.js').then((m) => {
          if (dead || !m?.createExerciseView) return;
          adopt(m.createExerciseView(holder, { targets: show.targets, count: show.count ?? 1, finger: show.finger }));
        });
        break;
      default:
        if (show) console.warn('Неизвестный show', show);
    }
  } catch (e) {
    console.warn('Не получилось показать', show, e);
  }

  return {
    get inner() { return inner; },
    destroy() {
      dead = true;
      try { inner?.destroy?.(); } catch (e) { console.warn(e); }
      holder.remove();
    },
  };
}
