import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { validateLesson, voiceLines, estimateSeconds } from '../app/js/core/lesson.js';
import { loadSong } from '../app/js/core/song.js';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const listJson = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.json')) : [];

// Ещё не написанные уроки; список сокращается по мере задач 13–14.
const TODO_LESSONS = [];

const songFiles = listJson('app/content/songs');
const songs = new Map(songFiles.map(f => { const j = read(`app/content/songs/${f}`); return [j.id, loadSong(j)]; }));
const sprites = new Set();
for (const dir of ['akkordiy', 'crew', 'caps']) for (const f of existsSync(`app/assets/${dir}`) ? readdirSync(`app/assets/${dir}`) : [])
  if (f.endsWith('.webp')) sprites.add(`${dir}/${f.replace(/\.webp$/, '')}`);
const ctx = { songs: new Set(songs.keys()), sprites };

const lessonFiles = listJson('app/content/lessons').filter(f => !f.startsWith('_'));
const lessons = lessonFiles.map(f => ({ f, data: read(`app/content/lessons/${f}`) }));
const planets = read('app/content/planets.json');
const common = read('app/content/common.json');

test('каждый урок валиден по схеме', () => {
  for (const { f, data } of lessons) assert.deepEqual(validateLesson(data, ctx), [], f);
});
test('имя файла совпадает с id урока', () => {
  for (const { f, data } of lessons) assert.equal(f, `${data.id}.json`);
});
test('planets.order: уроки и файлы согласованы', () => {
  const order = planets.order;
  assert.equal(new Set(order).size, order.length);
  assert.deepEqual(planets.planets.flatMap(p => p.lessons), order);
  for (const { data } of lessons) assert.ok(order.includes(data.id), `${data.id} нет в planets.order`);
  const have = new Set(lessons.map(l => l.data.id));
  for (const id of order) assert.ok(have.has(id) || TODO_LESSONS.includes(id), `нет файла урока ${id}`);
  for (const id of TODO_LESSONS) assert.ok(order.includes(id), `TODO ${id} не в order`);
});
test('планеты: награды ссылаются на существующие кепки', () => {
  for (const p of planets.planets) assert.ok(sprites.has(`caps/${p.reward.id}`), p.reward.id);
});
test('id реплик уникальны во всём контенте', () => {
  const seen = new Map();
  const add = (src, obj) => { for (const l of voiceLines(obj)) { assert.ok(!seen.has(l.id), `${l.id}: ${src} и ${seen.get(l.id)}`); seen.set(l.id, src); } };
  add('common.json', common);
  for (const { f, data } of lessons) add(f, data);
});
test('общие реплики: id с C-, ≤140 символов, нужное количество', () => {
  const want = { praise: 8, almost: 5, retry: 4, idle: 3, micOff: 1, wrongString: 6, stringNames: 6, guitarParts: 8, finish: 3, lessonStart: 3, planetDone: 2, levelUp: 2, meltDone: 2, tuned: 2, home: 3 };
  for (const [k, n] of Object.entries(want)) assert.equal(common[k].length, n, k);
  assert.deepEqual(Object.keys(common.ear), ['high', 'low', 'up', 'down', 'same', 'different']);
  assert.ok(common.tuneUp && common.tuneDown);
  for (const k of ['homeContinue', 'locked', 'allDone', 'namePlanet', 'checklistHow', 'mistakeStop', 'mistakeWatch', 'mistakeRetry', 'needInternet', 'finishAsk', 'finishThanks', 'stepFailed', 'soonStep']) assert.ok(common[k]?.id, k);
  for (const l of voiceLines(common)) {
    assert.match(l.id, /^C-/);
    assert.ok(l.text.length <= 140, `${l.id}: ${l.text.length}`);
    assert.ok(!l.text.includes('Фёдор'), `${l.id}: имя в общей реплике`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(l.text), `${l.id}: эмодзи в реплике`);
  }
});
test('общие реплики задачи 10: howTo (формулировки как в карточке пульта), этапы, темп, тюнер, слух, эхо, пульс', () => {
  assert.deepEqual(common.howTo.p.map(l => l.text), ['Большой палец на струну', 'Толкни струну к полу', 'Остановись на соседней струне']);
  assert.deepEqual(common.howTo.fingers.map(l => l.text), ['Кончик пальца на струну', 'Дёрни к ладошке', 'Палец снова на струну']);
  assert.deepEqual(Object.keys(common.play), ['together', 'solo', 'again', 'half']);
  for (const k of ['tempoSlower', 'tempoBack', 'tempoSlow', 'tempoFast']) assert.match(common[k]?.id, /^C-tempo/, k);
  assert.deepEqual(Object.keys(common.tuner), ['start', 'other', 'done']);
  assert.deepEqual(Object.keys(common.earLines), ['listen', 'touch']);
  assert.deepEqual(Object.keys(common.echoLines), ['listen', 'turn', 'yes', 'again']);
  assert.deepEqual(Object.keys(common.pulseLines), ['steady', 'again']);
});
test('wrongString и stringNames: по одной на струну', () => {
  const wo = ['первая', 'вторая', 'третья', 'четвёртая', 'пятая', 'шестая'];
  common.wrongString.forEach((l, i) => assert.ok(l.text.toLowerCase().includes(`${wo[i]} струна`), l.id));
  const ord = ['Первая', 'Вторая', 'Третья', 'Четвёртая', 'Пятая', 'Шестая'];
  const animals = ['комарик', 'птичка', 'зайка', 'лисичка', 'волк', 'медведь'];
  common.stringNames.forEach((l, i) => {
    assert.ok(l.text.startsWith(ord[i]), l.id);
    assert.ok(l.text.includes(animals[i]), `${l.id}: нет «${animals[i]}»`);
  });
});
test('озвучка: порядковые числительные словами, не цифрами', () => {
  // \b в JS не работает с кириллицей, поэтому lookahead
  const re = /\d-[яйе](?![а-яё])/i;
  const all = [...voiceLines(common), ...lessons.flatMap(l => voiceLines(l.data))];
  for (const l of all) assert.ok(!re.test(l.text), `${l.id}: «${l.text}»`);
});
test('guitarParts: все 8 частей', () => {
  const ids = common.guitarParts.map(l => l.id.replace('C-guitarParts-', ''));
  assert.deepEqual(ids, ['head', 'pegs', 'neck', 'frets', 'body', 'soundhole', 'bridge', 'strings']);
});
test('длительность уроков new/review: 240–720 с', () => {
  for (const { f, data } of lessons) if (['new', 'review'].includes(data.kind)) {
    const s = estimateSeconds(data, songs);
    assert.ok(s >= 240 && s <= 720, `${f}: ${Math.round(s)} с`);
  }
});

test('common.quiz: есть реплики для каждого вопроса и каждого предмета, цифры только словами', async () => {
  const { quizAsks, quizLine, quizIs, quizShort, quizSeek, QUIZ_ITEMS } = await import('../app/js/core/quiz-logic.js');
  const combos = [['string', undefined], ['finger', 'right'], ['finger', 'left'], ['note', undefined]];
  for (const [kind, hand] of combos) {
    for (const it of QUIZ_ITEMS[hand === 'left' ? 'fingerLeft' : hand === 'right' ? 'fingerRight' : kind]) {
      assert.ok(quizIs(common, kind, it)?.id, `is ${kind} ${it}`);
      for (const ask of quizAsks(kind, hand)) {
        assert.ok(quizLine(common, kind, ask, it)?.id, `${kind}/${ask}/${it}`);
        const sh = quizShort(common, kind, ask, it), sk = quizSeek(common, kind, ask, it);
        assert.ok(sh?.id && sk?.id, `short/seek ${kind}/${ask}/${it}`);
        assert.ok(sh.text.length <= 40 && sk.text.length <= 40, `короткие реплики короче 40: ${kind}/${ask}/${it}`);
      }
    }
  }
  const lines = voiceLines(common.quiz);
  assert.ok(lines.length >= 60);
  for (const l of lines) {
    assert.ok(!/\d/.test(l.text), `${l.id}: цифра в реплике`);
    assert.ok(!(l.tts ?? '').match(/[A-Za-z]/), `${l.id}: латиница в tts`);
  }
  assert.match(quizLine(common, 'string', 'name', 6).text, /толст/);
  assert.match(quizLine(common, 'string', 'name', 1).text, /тонк/);
  assert.equal(quizLine(common, 'string', 'letter', 4).tts.includes('Дэ'), true);
  assert.equal(quizLine(common, 'note', 'letter', 'G').tts.includes('Гэ'), true);
});
test('уроки: у каждого quiz есть строки common.quiz', async () => {
  const { quizLine, quizIs } = await import('../app/js/core/quiz-logic.js');
  for (const { f, data } of lessons) for (const s of data.steps.filter(x => x.type === 'quiz'))
    for (const it of s.items) {
      assert.ok(quizLine(common, s.kind, s.ask, it)?.id, `${f}: нет вопроса ${s.kind}/${s.ask}/${it}`);
      assert.ok(quizIs(common, s.kind, it)?.id, `${f}: нет is ${s.kind}/${it}`);
    }
});
test('Z play: если в targets есть и третья, и первая струна — карта пальцев с "3":"p"', () => {
  for (const { f, data } of lessons) if (/^Z\d+\.json$/.test(f))
    for (const s of data.steps) if (s.type === 'play') {
      const strs = new Set(s.targets.map(t => parseInt(t, 10)));
      if (strs.has(3) && strs.has(1)) {
        assert.ok(s.finger && typeof s.finger === 'object' && s.finger['3'] === 'p', `${f} ${s.prompt.id}: нужна карта {"3":"p","1":"im"}`);
        assert.equal(s.finger['1'], 'im', `${f} ${s.prompt.id}`);
      }
    }
});
test('струны не называются «верх/низ»; нет «в»/«н» как имён струн и labels:"vn"', () => {
  const re = /(?<![а-яё])(верх|низ|нижн)(?![а-яё]*к)|«[вн]»/iu;
  const strings = (o, out = []) => {
    if (typeof o === 'string') out.push(o);
    else if (Array.isArray(o)) o.forEach(x => strings(x, out));
    else if (o && typeof o === 'object') for (const v of Object.values(o)) strings(v, out);
    return out;
  };
  for (const { f, data } of [...lessons, { f: 'common.json', data: common }])
    for (const s of strings(data)) assert.ok(!re.test(s), `${f}: «${s}»`);
  for (const { f, data } of lessons) assert.ok(!/"labels":\s*"(vn|fret)"/.test(JSON.stringify(data)), `${f}: labels vn/fret`);
});
