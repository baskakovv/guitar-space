// Схема урока: проверка, реплики для озвучки, оценка длительности.
import { timeline } from './song.js';
import { parseSF } from './notes.js';
import { parseRhythm } from './rhythm.js';
import { EASY_CHORDS, CHORD_PARTS, isMinor } from './chords.js';
import { quizAsks, quizItemError } from './quiz-logic.js';
import { HEROES } from './heroes.js';
import { LADDER_MIN, tempoLadder, loopsForMinNotes } from './perform.js';

export const BLOCKS = ['ritual', 'warmup', 'new', 'game', 'song', 'final'];
export const STEP_TYPES = ['say', 'checklist', 'mistake', 'video', 'ear', 'play', 'tune', 'echo', 'pulse', 'quiz', 'song', 'melt', 'record', 'checkStrings', 'finish', 'rhythm', 'meteors', 'sing', 'chord', 'story', 'fingers', 'press'];
const GUESTS = ['drums', 'bass', 'violin', 'keys']; // кто может прийти в песню гостем (как MUSICIANS в core/band.js)
export const RHYTHM_WAYS = ['listen', 'clap', 'tap', 'string', 'any']; // any — как удобно: хлопок или струна в микрофон либо экран (дуэль)
/** Сцены анимации «Как прижимать струну» (шаг press; рисует ui/visuals/press-scene.js, порядок тот же). */
export const PRESS_SCENE_IDS = ['rule', 'shape', 'spot'];

const POSES = ['wave', 'explain', 'guitar', 'celebrate', 'think', 'oops'];
const PARTS = ['head', 'pegs', 'neck', 'frets', 'body', 'soundhole', 'bridge', 'strings'];
const MAX_LINE = 220;
const DEFAULT_TEMPO = { green: 60, yellow: 70, red: 80 };

const isInt = v => Number.isInteger(v);
const isStr = v => typeof v === 'string' && v.length > 0;
const isStringNo = v => isInt(v) && v >= 1 && v <= 6;
const isSF = v => { try { parseSF(v); return true; } catch { return false; } };
const sfList = v => Array.isArray(v) && v.length > 0 && v.every(isSF);
const stringList = v => Array.isArray(v) && v.length > 0 && v.every(isStringNo);

/** Все объекты с `id` и `text` (реплики), рекурсивно, в порядке обхода. */
export function voiceLines(obj) {
  const out = [];
  (function walk(o) {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === 'object') {
      if (typeof o.id === 'string' && typeof o.text === 'string') {
        const l = { id: o.id, text: o.text };
        if (o.tts !== undefined) l.tts = o.tts;
        if (o.who !== undefined) l.who = o.who; // чей голос (шаг story)
        out.push(l);
      }
      Object.values(o).forEach(walk);
    }
  })(obj);
  return out;
}

function checkShow(show, err, sprites) {
  if (show === undefined) return;
  if (!show || typeof show !== 'object') return err('show должен быть объектом');
  switch (show.kind) {
    case 'sprite':
      if (!isStr(show.src)) err('show.sprite: нет src');
      else if (sprites && !sprites.has(show.src)) err(`спрайт «${show.src}» не найден`);
      break;
    case 'guitar':
      if (show.highlight !== undefined && !PARTS.includes(show.highlight)) err(`show.guitar: неизвестная часть «${show.highlight}»`);
      break;
    case 'strings':
      if (!['numbers', 'names', 'animals', 'none'].includes(show.labels)) err('show.strings: labels должен быть numbers|names|animals|none');
      if (show.highlight !== undefined && !stringList(show.highlight)) err('show.strings: highlight — номера струн 1–6');
      break;
    case 'hand':
      if (!['right', 'left'].includes(show.hand)) err('show.hand: hand должен быть right|left');
      break;
    case 'note':
      if (!isStr(show.sf)) err('show.note: нет sf');
      break;
    case 'fretboard': {
      if (show.labels !== undefined && !['none', 'numbers', 'names', 'animals', 'notes'].includes(show.labels)) err('show.fretboard: labels должен быть none|numbers|names|animals|notes');
      if (show.marks !== undefined) {
        if (!Array.isArray(show.marks)) err('show.fretboard: marks — массив');
        else show.marks.forEach(m => {
          try { parseSF(m?.sf); } catch { err(`show.fretboard: неверный sf «${m?.sf}»`); }
          if (m?.finger !== undefined && ![1, 2, 3, 4].includes(m.finger)) err('show.fretboard: finger метки 1–4');
        });
      }
      if (show.target !== undefined) {
        if (!isStringNo(show.target?.string)) err('show.fretboard: target.string 1–6');
        if (show.target?.finger !== undefined && !['p', 'i', 'm', 'a'].includes(show.target.finger)) err('show.fretboard: target.finger p|i|m|a');
      }
      break;
    }
    case 'tab':
      if (!isStr(show.song)) err('show.tab: нет song');
      if (!['green', 'yellow', 'red'].includes(show.level)) err('show.tab: level должен быть green|yellow|red');
      if (show.bars !== undefined && !(Array.isArray(show.bars) && show.bars.length === 2 && show.bars.every(isInt) && show.bars[0] <= show.bars[1])) err('show.tab: bars [from,to]');
      if (show.labels !== undefined && !['fingers', 'fret', 'notes', 'animals'].includes(show.labels)) err('show.tab: labels должен быть fingers|fret|notes|animals');
      if (show.finger !== undefined) {
        const okF = v => typeof v === 'string' && ['p', 'i', 'm', 'a', 'im', 'ima'].includes(v);
        const f = show.finger;
        if (!(okF(f) || (f && typeof f === 'object' && !Array.isArray(f) && Object.entries(f).every(([k, v]) => /^[1-6]$/.test(k) && okF(v))))) err('show.tab: finger — p|i|m|a|im|ima или карта {струна: палец}');
      }
      break;
    case 'exercise':
      if (!stringList(show.targets)) err('show.exercise: targets — номера струн 1–6');
      { const fe = fingerError(show.finger, show.targets); if (fe) err(`show.exercise: ${fe}`); }
      break;
    case 'train':
      try { parseRhythm(show.pattern, { meter: show.meter }); } catch (e) { err(`show.train: ${e.message}`); }
      break;
    case 'staff':
      if (!sfList(show.notes) || show.notes.length > 8) err('show.staff: notes — от 1 до 8 нот, например 1-0');
      break;
    default: err(`show: неизвестный вид «${show.kind}»`);
  }
}

const FINGER_CODES = ['p', 'i', 'm', 'a', 'im', 'ima'];
const MAP_FINGERS = ['p', 'i', 'm', 'a', 'im'];
/** Проверка finger у упражнения: код или карта {струна: палец}; возвращает текст ошибки или null. */
function fingerError(f, targets) {
  if (typeof f === 'string') return FINGER_CODES.includes(f) ? null : 'finger должен быть p|i|m|a|im|ima или карта по струнам';
  if (!f || typeof f !== 'object' || Array.isArray(f)) return 'finger должен быть p|i|m|a|im|ima или карта по струнам';
  for (const [k, v] of Object.entries(f)) {
    if (!/^[1-6]$/.test(k)) return `finger-карта: ключ «${k}» — номер струны 1–6`;
    if (!MAP_FINGERS.includes(v)) return `finger-карта: значение «${v}» — p|i|m|a|im`;
  }
  const miss = (Array.isArray(targets) ? targets : []).find(t => !(String(t) in f));
  return miss === undefined ? null : `finger-карта: для струны ${miss} нет пальца`;
}

/** Проверка шагов (урока или тренировки); `prefix` — id урока/тренировки, с него начинаются id реплик. */
function validateSteps(steps, prefix, ctx, { allowFinish }) {
  const errors = [];
  let lastBlock = -1;
  let ordered = true;
  steps.forEach((s, i) => {
    const name = s?.id ?? s?.prompt?.id ?? `шаг ${i + 1}`;
    const err = m => errors.push(`Шаг ${name} (${s?.type}): ${m}`);
    if (!s || typeof s !== 'object') return errors.push(`Шаг ${i + 1}: не объект`);
    if (!STEP_TYPES.includes(s.type)) return err(`неизвестный тип «${s.type}»`);
    const b = BLOCKS.indexOf(s.block);
    if (b < 0) err(`неизвестный блок «${s.block}»`);
    else {
      if (b < lastBlock && ordered) { ordered = false; err('блоки не по порядку'); }
      lastBlock = Math.max(lastBlock, b);
    }
    if (s.dad !== undefined && !isStr(s.dad)) err('dad должен быть строкой');
    if (s.after !== undefined && (!/^[A-Z]\d+$/.test(s.after) || s.after === prefix)) err('after: id другого урока (шаг виден, когда тот пройден)');
    if (s.type === 'finish' && !allowFinish) err('finish в тренировке не нужен');
    else if (s.type === 'finish' && i !== steps.length - 1) err('finish должен быть последним');

    const line = (obj, label) => {
      if (!obj || !isStr(obj.id) || !isStr(obj.text)) return err(`${label}: нужна реплика с id и text`);
      if (!obj.id.startsWith(`${prefix}-`)) err(`id реплики «${obj.id}» должен начинаться с «${prefix}-»`);
      if (obj.text.length > MAX_LINE) err(`реплика ${obj.id} длиннее ${MAX_LINE} символов (${obj.text.length})`);
      if (obj.tts !== undefined && !isStr(obj.tts)) err(`реплика ${obj.id}: tts должен быть строкой`);
    };

    switch (s.type) {
      case 'say':
        line(s, 'say');
        if (s.pose !== undefined && !POSES.includes(s.pose)) err(`неизвестная поза «${s.pose}»`);
        checkShow(s.show, err, ctx.sprites);
        break;
      case 'checklist':
        line(s.prompt, 'prompt');
        if (!Array.isArray(s.items) || s.items.length < 1 || s.items.length > 6) err('items: от 1 до 6');
        else s.items.forEach(it => {
          if (!isStr(it?.icon) || !isStr(it?.label)) err('item: нужны icon и label');
          else if (it.label.trim().split(/\s+/).length > 3) err(`label «${it.label}» длиннее 3 слов`);
        });
        break;
      case 'mistake':
        line(s.prompt, 'prompt'); line(s.explain, 'explain');
        checkShow(s.show, err, ctx.sprites);
        if (!Array.isArray(s.options) || s.options.length < 2) err('options: минимум 2');
        else {
          if (s.options.filter(o => o?.correct === true).length !== 1) err('options: должен быть ровно один верный');
          if (s.options.some(o => !isStr(o?.label) || typeof o.correct !== 'boolean')) err('option: нужны label и correct:boolean');
        }
        break;
      case 'video':
        if (!['rutube', 'youtube'].includes(s.platform)) err('platform должен быть rutube|youtube');
        if (!isStr(s.videoId)) err('нет videoId');
        if (!isStr(s.title)) err('нет title');
        if (!(s.seconds > 0)) err('seconds должно быть > 0');
        break;
      case 'ear':
        if (!['high-low', 'up-down', 'which-string', 'same-different', 'major-minor'].includes(s.game)) err('неизвестная game');
        if (s.game === 'major-minor') {
          if (!Array.isArray(s.chords) || !s.chords.every(c => c in EASY_CHORDS && c !== 'G7') || !s.chords.some(isMinor) || s.chords.every(isMinor)) err('chords: лёгкие аккорды, есть и мажор, и минор');
        } else if (!stringList(s.strings)) err('strings: номера 1–6');
        if (!(isInt(s.rounds) && s.rounds > 0)) err('rounds должно быть > 0');
        line(s.prompt, 'prompt');
        break;
      case 'play':
        line(s.prompt, 'prompt');
        if (!stringList(s.targets)) err('targets: номера струн 1–6');
        if (!(isInt(s.count) && s.count > 0)) err('count должно быть > 0');
        { const fe = fingerError(s.finger, s.targets); if (fe) err(fe); }
        break;
      case 'tune':
        line(s.prompt, 'prompt');
        if (!stringList(s.strings)) err('strings: номера струн 1–6');
        break;
      case 'echo':
        line(s.prompt, 'prompt');
        if (!Array.isArray(s.patterns) || !s.patterns.length || !s.patterns.every(p => typeof p === 'string' && /^(ta|ti-ti|ta-a|sh)( (ta|ti-ti|ta-a|sh))*$/.test(p))) err('patterns: токены ta ti-ti ta-a sh');
        if (!['clap', 'string'].includes(s.input)) err('input должен быть clap|string');
        if (s.input === 'string' && !isStringNo(s.string)) err('для input=string нужен string 1–6');
        if (!(s.tempo > 0)) err('tempo должно быть > 0');
        break;
      case 'pulse':
        line(s.prompt, 'prompt');
        if (!(s.beats > 0)) err('beats должно быть > 0');
        if (!(s.tempo > 0)) err('tempo должно быть > 0');
        if (!['step', 'clap', 'tap'].includes(s.action)) err('action должен быть step|clap|tap');
        break;
      case 'rhythm':
        line(s.prompt, 'prompt');
        if (![2, 3, 4].includes(s.meter)) err('meter должен быть 2|3|4');
        else try { if (parseRhythm(s.pattern, { meter: s.meter }).bars > 4) err('pattern: не больше 4 тактов'); } catch (e) { err(e.message); }
        if (!(s.tempo > 0)) err('tempo должно быть > 0');
        if (!Array.isArray(s.ways) || !s.ways.length || !s.ways.every(w => RHYTHM_WAYS.includes(w))) err(`ways: ${RHYTHM_WAYS.join(' ')}`);
        else if (s.ways.includes('string') && !isStringNo(s.string)) err('для ways=string нужен string 1–6');
        if (s.rounds !== undefined && !(isInt(s.rounds) && s.rounds >= 1 && s.rounds <= 4)) err('rounds: целое 1..4');
        for (const k of ['strict', 'quick']) if (s[k] !== undefined && typeof s[k] !== 'boolean') err(`${k}: true или false`);
        break;
      case 'meteors':
        line(s.prompt, 'prompt');
        if (!sfList(s.targets)) err('targets: список sf, например 2-1');
        if (!(isInt(s.rounds) && s.rounds >= 1 && s.rounds <= 20)) err('rounds: целое 1..20');
        if (!(s.fallSec >= 6 && s.fallSec <= 15)) err('fallSec: от 6 до 15');
        if (!['note', 'color', 'staff', 'string'].includes(s.label)) err('label должен быть note|color|staff|string');
        break;
      case 'sing':
        line(s.prompt, 'prompt');
        if (!sfList(s.notes) || s.notes.length > 8) err('notes: от 1 до 8 нот, например 1-0');
        if (typeof s.rated !== 'boolean') err('rated должен быть true|false');
        break;
      case 'story':
        if (!Array.isArray(s.frames) || s.frames.length < 1 || s.frames.length > 6) { err('frames: от 1 до 6 кадров'); break; }
        if (s.bg !== undefined && !isStr(s.bg)) err('bg: путь к картинке');
        s.frames.forEach((f, k) => {
          line(f, `кадр ${k + 1}`);
          if (!(f?.who in HEROES)) err(`кадр ${k + 1}: нет героя «${f?.who}»`);
          else if (!HEROES[f.who].poses.includes(f.pose)) err(`кадр ${k + 1}: у героя «${f.who}» нет позы «${f.pose}»`);
        });
        break;
      case 'press':
        if (!Array.isArray(s.scenes) || s.scenes.length < 1 || s.scenes.length > 6) { err('scenes: от 1 до 6 сцен'); break; }
        s.scenes.forEach((sc, k) => {
          if (!PRESS_SCENE_IDS.includes(sc?.id)) err(`сцена ${k + 1}: нет сцены «${sc?.id}» (${PRESS_SCENE_IDS.join(' ')})`);
          line(sc?.line, `сцена ${k + 1}`);
        });
        break;
      case 'chord':
        line(s.prompt, 'prompt');
        if (!Array.isArray(s.chords) || !s.chords.length) err('chords: список аккордов');
        else for (const c of s.chords) if (!(c in EASY_CHORDS)) err(`chords: нет лёгкого аккорда «${c}» (${Object.keys(EASY_CHORDS).join(' ')})`);
        if (!Array.isArray(s.parts) || !s.parts.length || !s.parts.every(p => CHORD_PARTS.includes(p))) err(`parts: ${CHORD_PARTS.join(' ')}`);
        else if (s.parts.includes('change')) {
          if (new Set(s.chords).size < 2) err('для change нужно хотя бы два разных аккорда');
          if (!(isInt(s.changes) && s.changes >= 2 && s.changes <= 24)) err('changes: целое 2..24');
        }
        break;
      case 'quiz': {
        line(s, 'quiz');
        if (s.hand !== undefined && !['right', 'left'].includes(s.hand)) err('hand должен быть right|left');
        if (s.hand !== undefined && s.kind !== 'finger') err('hand только для kind=finger');
        const ie = quizItemError(s.kind, s.hand, s.items);
        if (ie) err(ie);
        else if (!quizAsks(s.kind, s.hand).includes(s.ask)) err(`ask «${s.ask}» не подходит к ${s.kind}`);
        break;
      }
      case 'song':
        line(s.prompt, 'prompt');
        if (!isStr(s.song)) err('нет song');
        else if (ctx.songs && !ctx.songs.has(s.song)) err(`песня «${s.song}» не найдена`);
        if (!['green', 'yellow', 'red'].includes(s.level)) err('level должен быть green|yellow|red');
        if (!(isInt(s.repeats) && s.repeats > 0)) err('repeats должно быть > 0');
        if (s.bars !== undefined && !(Array.isArray(s.bars) && s.bars.length === 2 && s.bars.every(isInt) && s.bars[0] <= s.bars[1])) err('bars: [from,to]');
        if (s.perform !== undefined && typeof s.perform !== 'boolean') err('perform должен быть true|false');
        if (s.concert !== undefined && typeof s.concert !== 'boolean') err('concert должен быть true|false');
        else if (s.concert && s.perform !== true) err('concert — только вместе с perform: true');
        if (s.guests !== undefined && !(Array.isArray(s.guests) && s.guests.length > 0 && s.guests.every(g => GUESTS.includes(g)))) err(`guests: ${GUESTS.join(' ')}`);
        if (s.ladder !== undefined && !(Array.isArray(s.ladder) && s.ladder.length > 0 && s.ladder.every(v => isInt(v) && v >= LADDER_MIN) && s.ladder.every((v, k, a) => k === 0 || v > a[k - 1]))) err(`ladder: темпы по возрастанию, каждый ≥ ${LADDER_MIN}`);
        break;
      case 'checkStrings':
        if (s.prompt !== undefined) line(s.prompt, 'prompt');
        break;
      case 'melt':
        line(s.prompt, 'prompt');
        if (!Array.isArray(s.targets) || !s.targets.length || !s.targets.every(isStr)) err('targets: список sf');
        if (!(isInt(s.rounds) && s.rounds > 0)) err('rounds должно быть > 0');
        if (!['string', 'note', 'color'].includes(s.label)) err('label должен быть string|note|color');
        break;
      case 'fingers': {
        if (s.prompt !== undefined) line(s.prompt, 'prompt');
        if (!(isInt(s.rounds) && s.rounds > 0)) err('rounds должно быть > 0');
        if (s.drill === 'ladder') {
          if (!(isInt(s.string) && s.string >= 1 && s.string <= 6)) err('string: 1..6');
          if (!Array.isArray(s.frets) || s.frets.length < 2 || !s.frets.every(f => isInt(f) && f >= 1 && f <= 4) || !s.frets.every((f, k, a) => k === 0 || f > a[k - 1])) err('frets: лады 1..4 по возрастанию, не меньше двух');
          if (s.tempo !== undefined && !(s.tempo > 0)) err('tempo должно быть > 0');
        } else if (s.drill === 'anchor') {
          if (!Array.isArray(s.pairs) || !s.pairs.length) err('pairs: список пар [low, high]');
          else for (const p of s.pairs) {
            const [a, b] = Array.isArray(p) && p.length === 2 && p.every(x => /^[1-6]-\d{1,2}$/.test(x)) ? p.map(parseSF) : [];
            if (!a || !b) err('pairs: пара [lowSf, highSf]');
            else if (a.string !== b.string) err(`pairs: «${p}» — пальцы на разных струнах`);
            else if (!(a.fret > 0 && b.fret > a.fret)) err(`pairs: «${p}» — нужен лад high > low > 0`);
          }
          if (s.seconds !== undefined && !(s.seconds > 0)) err('seconds должно быть > 0');
        } else err('drill должен быть ladder|anchor');
        break;
      }
      case 'record':
        line(s.prompt, 'prompt');
        if (!isStr(s.title)) err('нет title');
        if (!(s.seconds > 0)) err('seconds должно быть > 0');
        break;
    }
  });
  return errors;
}

export function validateLesson(lesson, ctx = {}) {
  const errors = [];
  const L = lesson?.id ?? '?';
  const top = m => errors.push(`Урок ${L}: ${m}`);
  if (!lesson || typeof lesson !== 'object') return ['Урок: не объект'];
  if (!/^[A-Z]\d+$/.test(lesson.id ?? '')) top('id урока должен выглядеть как K1 или Z10');
  if (!isStr(lesson.planet)) top('нет planet');
  if (!isStr(lesson.title)) top('нет title');
  if (!['new', 'review', 'game'].includes(lesson.kind)) top('kind должен быть new|review|game');
  if (!Array.isArray(lesson.steps) || lesson.steps.length === 0) { top('нет шагов'); return errors; }

  const steps = lesson.steps;
  errors.push(...validateSteps(steps, lesson.id, ctx, { allowFinish: true }));
  if (steps.filter(s => s?.type === 'finish').length !== 1) top('нет finish (нужен ровно один, последним)');

  const seen = new Set();
  for (const l of voiceLines(lesson)) {
    if (seen.has(l.id)) top(`id реплики «${l.id}» повторяется`);
    seen.add(l.id);
  }
  return errors;
}

const fingerKey = f => (typeof f === 'string' ? f : Object.keys(f).sort().map(k => `${k}:${f[k]}`).join('+'));
const playKey = s => `${fingerKey(s.finger)}|${s.targets.join(',')}`;
/**
 * Первое ли это в уроке упражнение play с теми же finger+targets (на нём идут этапы «Смотри» и «Вместе»).
 * `from` — шаг, с которого урок открыт: «Смотри» до него не показывали, поэтому считаем с него.
 */
export function isFirstPlay(steps, index, from = 0) {
  const key = playKey(steps[index]);
  for (let j = Math.max(0, from); j < index; j++) if (steps[j].type === 'play' && playKey(steps[j]) === key) return false;
  return true;
}

/** Оценка длительности урока в секундах. */
export function estimateSeconds(lesson, songs = new Map()) {
  let t = 0;
  for (const l of voiceLines(lesson)) t += l.text.length / 14;
  for (const [idx, s] of lesson.steps.entries()) {
    switch (s.type) {
      case 'play': t += s.targets.length * s.count * 2.5 + (isFirstPlay(lesson.steps, idx) ? 15 : 0); break;
      case 'tune': t += 60; break;
      case 'checkStrings': t += 40; break;
      case 'ear': t += s.rounds * 7; break;
      case 'echo': t += s.patterns.length * 10; break;
      case 'quiz': t += s.items.length * 8 + 6; break;
      case 'pulse': t += s.beats * 60 / s.tempo + 5; break;
      case 'rhythm': t += s.ways.length * ((s.meter + parseRhythm(s.pattern, { meter: s.meter }).totalBeats * (s.rounds ?? 1)) * 60 / s.tempo + 5); break;
      case 'song': {
        const song = songs.get(s.song);
        if (song) {
          const tempo = s.tempo ?? song.tempo?.[s.level] ?? DEFAULT_TEMPO[s.level];
          const tl = timeline(song, s.level, { tempo, bars: s.bars });
          if (s.perform) {
            // «Смотри» + репетиция (×1,5) на целевом темпе + выступления по ступеням (короткий кусок — петлёй) + 20 с;
            // концерт (concert) — без «Смотри» и репетиции
            const loops = loopsForMinNotes(tl.events.length);
            const perfBeats = tl.countInBeats + (tl.totalBeats - tl.countInBeats) * loops;
            const rungs = s.ladder ?? tempoLadder(tempo);
            t += (s.concert ? 0 : tl.totalBeats * 60 / tempo * 2.5) + rungs.reduce((sum, r) => sum + perfBeats * 60 / r, 0) + 20;
          } else t += tl.totalBeats * 60 / tempo * s.repeats + 10;
        } else t += 10;
        break;
      }
      case 'melt': t += s.rounds * 6; break;
      case 'fingers': t += s.drill === 'ladder' ? s.rounds * (s.frets?.length ?? 3) * 60 / (s.tempo ?? 60) + 10 : (s.seconds ?? s.rounds * (s.pairs?.length ?? 1) * 8) + 10; break;
      case 'press': t += s.scenes.length * 13; break; // анимация сцены ≈ 10–13 с
      case 'chord': t += s.chords.length * ((s.parts.includes('shape') ? 10 : 0) + (s.parts.includes('strings') ? 12 : 0) + (s.parts.includes('strum') ? 8 : 0)) + (s.parts.includes('change') ? s.changes * 3.5 : 0); break;
      case 'sing': t += s.notes.length * 5; break;
      case 'meteors': t += s.rounds * s.fallSec * 0.6; break;
      case 'checklist': t += s.items.length * 5; break;
      case 'mistake': t += 15; break;
      case 'video': t += s.seconds; break;
      case 'record': t += s.seconds + 10; break;
      case 'finish': t += 15; break;
    }
  }
  return t;
}

/** Тренировки: {trainings:[{id:'t01', title ≤ 32, icon, unlockAfter: id урока|null, minutes 1..3, steps}]}; шаги — по правилам урока, без finish. */
export function validateTrainings(data, ctx = {}) {
  const errors = [];
  if (!data || !Array.isArray(data.trainings) || data.trainings.length === 0) return ['Тренировки: нужен непустой массив trainings'];
  const ids = new Set(), lineIds = new Set();
  for (const t of data.trainings) {
    const T = t?.id ?? '?';
    const top = m => errors.push(`Тренировка ${T}: ${m}`);
    if (!t || typeof t !== 'object') { top('не объект'); continue; }
    if (!/^t\d\d$/.test(t.id ?? '')) top('id должен выглядеть как t01');
    else if (ids.has(t.id)) top('id повторяется');
    ids.add(t.id);
    if (!isStr(t.title) || t.title.length > 32) top('title: строка до 32 символов');
    if (!isStr(t.icon)) top('нет icon');
    if (t.unlockAfter !== null && !(typeof t.unlockAfter === 'string' && /^[A-Z]\d+$/.test(t.unlockAfter))) top('unlockAfter: id урока или null');
    else if (t.unlockAfter && ctx.lessons && !ctx.lessons.has(t.unlockAfter)) top(`урок «${t.unlockAfter}» не найден`);
    if (!(isInt(t.minutes) && t.minutes >= 1 && t.minutes <= 3)) top('minutes: целое 1..3');
    if (!Array.isArray(t.steps) || t.steps.length === 0) { top('нет шагов'); continue; }
    errors.push(...validateSteps(t.steps, T, ctx, { allowFinish: false }).map(e => `Тренировка ${T}: ${e}`));
    for (const l of voiceLines(t)) {
      if (lineIds.has(l.id)) top(`id реплики «${l.id}» повторяется`);
      lineIds.add(l.id);
    }
  }
  return errors;
}
