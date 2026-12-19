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
for (const dir of ['akkordiy', 'crew', 'caps', 'lessons']) for (const f of existsSync(`app/assets/${dir}`) ? readdirSync(`app/assets/${dir}`) : [])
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
  assert.deepEqual(Object.keys(common.ear), ['high', 'low', 'up', 'down', 'same', 'major', 'minor', 'different']);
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
  assert.deepEqual(Object.keys(common.earLines), ['listen', 'touch', 'play']);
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
    // Z11: папа (19.12) взял все четыре ролика про левую руку; их можно пропустить «Дальше» — в лимит не идут
    const films = data.id === 'Z11' ? data.steps.filter((x) => x.type === 'video').reduce((t, x) => t + x.seconds, 0) : 0;
    const s = estimateSeconds(data, songs) - films;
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

// ---- тренировки, checkStrings, perform, этюды (план 2026-12-13) ----
import { validateTrainings } from '../app/js/core/lesson.js';
import { timeline, orchestra } from '../app/js/core/song.js';

const sayStep = (id, block = 'new') => ({ type: 'say', block, id, text: 'Привет!' });
const goodTraining = (n = '01') => ({
  id: `t${n}`, title: 'Разминка басов', icon: '🎸', unlockAfter: null, minutes: 2,
  steps: [{ type: 'checkStrings', block: 'warmup' }, sayStep(`t${n}-a`)],
});
const etude = (kind = 'etude') => ({
  id: 'e01', title: 'Этюд', kind, meter: [4, 4], key: 'C', tempo: { green: 60, yellow: 70, red: 80 },
  accompaniment: { melody: null, melodyShift: 0, bass: false, pad: null },
  bars: { green: [[{ sf: '6-0', d: 1 }, { sf: '6-0', d: 1 }, { sf: '5-0', d: 1 }, { sf: '5-0', d: 1 }]] },
  form: [0],
});

test('validateTrainings: хороший пример', () => {
  assert.deepEqual(validateTrainings({ trainings: [goodTraining('01'), goodTraining('02')] }, ctx), []);
});
test('validateTrainings: плохие примеры', () => {
  const bad = (patch) => validateTrainings({ trainings: [{ ...goodTraining(), ...patch }] }, ctx);
  assert.ok(bad({ id: 'x1' }).length);
  assert.ok(bad({ title: 'я'.repeat(33) }).length);
  assert.ok(bad({ icon: '' }).length);
  assert.ok(bad({ unlockAfter: 5 }).length);
  assert.ok(bad({ minutes: 4 }).length);
  assert.ok(bad({ minutes: 0 }).length);
  assert.ok(bad({ steps: [] }).length);
  assert.ok(bad({ steps: [{ type: 'finish', block: 'final' }] }).length, 'finish запрещён');
  assert.ok(bad({ steps: [{ type: 'nope', block: 'new' }] }).length);
  assert.ok(bad({ steps: [sayStep('zz-a')] }).length, 'реплика должна начинаться с id тренировки');
  assert.ok(validateTrainings({ trainings: [goodTraining(), goodTraining()] }, ctx).some(e => /повтор/.test(e)));
  assert.ok(validateTrainings({}, ctx).length);
});
test('шаг checkStrings и song.perform/ladder валидны', () => {
  const song = { type: 'song', block: 'song', prompt: { id: 'Z1-p', text: 'Играй' }, song: [...songs.keys()][0] ?? 'x', level: 'green', repeats: 1 };
  const lesson = (steps) => ({ id: 'Z1', planet: 'p', title: 't', kind: 'new', steps: [...steps, { type: 'finish', block: 'final', id: 'Z1-f', text: 'Конец' }] });
  const c = { ...ctx, songs: new Set([song.song]) };
  assert.deepEqual(validateLesson(lesson([{ type: 'checkStrings', block: 'warmup' }, { ...song, perform: true, ladder: [40, 50, 60] }]), c), []);
  assert.ok(validateLesson(lesson([{ ...song, perform: true, ladder: [60, 50] }]), c).length);
  assert.ok(validateLesson(lesson([{ ...song, perform: true, ladder: [30, 50] }]), c).length);
  assert.ok(validateLesson(lesson([{ ...song, perform: 'yes' }]), c).length);
});
test('song.concert: true|false и только вместе с perform', () => {
  const song = { type: 'song', block: 'song', prompt: { id: 'Z1-p', text: 'Играй' }, song: [...songs.keys()][0] ?? 'x', level: 'green', repeats: 1 };
  const lesson = (steps) => ({ id: 'Z1', planet: 'p', title: 't', kind: 'new', steps: [...steps, { type: 'finish', block: 'final', id: 'Z1-f', text: 'Конец' }] });
  const c = { ...ctx, songs: new Set([song.song]) };
  assert.deepEqual(validateLesson(lesson([{ ...song, perform: true, concert: true }]), c), []);
  assert.deepEqual(validateLesson(lesson([{ ...song, perform: true, concert: false }]), c), []);
  assert.ok(validateLesson(lesson([{ ...song, perform: true, concert: 'yes' }]), c).some(e => /concert/.test(e)));
  assert.ok(validateLesson(lesson([{ ...song, concert: true }]), c).some(e => /concert/.test(e)));
});
test('этюд-песня проходит loadSong, timeline и orchestra (только щелчки)', () => {
  const s = loadSong(etude());
  const tl = timeline(s, 'green');
  assert.equal(tl.events.length, 4);
  assert.ok(orchestra(s, 'green').every(e => e.voice === 'click'));
  assert.throws(() => loadSong({ ...etude(), accompaniment: { melody: 'green', bass: true, pad: null } }), /этюд/i);
  assert.throws(() => loadSong({ ...etude('bogus') }));
  const two = etude(); two.bars.yellow = two.bars.green;
  assert.throws(() => loadSong(two), /уровн/);
});
test('estimateSeconds: song с perform считает «Смотри» + репетицию + ступени + 20 с', () => {
  const e = loadSong(etude());
  const lesson = { id: 'Z1', steps: [{ type: 'song', block: 'song', song: 'e01', level: 'green', repeats: 1, perform: true, ladder: [40, 50, 60] }] };
  const look = 8 * 60 / 60;                       // «Смотри» на цели: 4 доли счёта + 4 доли нот при 60
  const perf = (tempo) => (4 + 4 * 3) * 60 / tempo; // 4 ноты → петля ×3, счёт один раз
  const want = look + look * 1.5 + perf(40) + perf(50) + perf(60) + 20;
  assert.ok(Math.abs(estimateSeconds(lesson, new Map([['e01', e]])) - want) < 1e-6);
  const concert = { ...lesson, steps: [{ ...lesson.steps[0], concert: true }] }; // концерт: без «Смотри» и репетиции
  assert.ok(Math.abs(estimateSeconds(concert, new Map([['e01', e]])) - (want - look * 2.5)) < 1e-6);
});
test('estimateSeconds: checkStrings — 40 с', () => {
  assert.equal(estimateSeconds({ id: 'Z1', steps: [{ type: 'checkStrings', block: 'warmup' }] }), 40);
});

// ---- реальные тренировки и этюды (Task 6) ----
test('trainings.json: 16 тренировок, схема валидна, песни и уроки существуют', () => {
  const t = read('app/content/trainings.json');
  const lessonIds = new Set(lessons.map(l => l.data.id));
  assert.deepEqual(validateTrainings(t, { ...ctx, lessons: lessonIds }), []);
  assert.deepEqual(t.trainings.map(x => x.id), Array.from({ length: 16 }, (_, i) => `t${String(i + 1).padStart(2, '0')}`));
  const unlock = ['K3', 'K3', 'K3', 'K3', 'K3', 'K3', 'K4', 'K4', 'K5', 'K6', 'Z1', 'Z7', 'Z2', 'Z3', 'Z6', 'K4'];
  assert.deepEqual(t.trainings.map(x => x.unlockAfter), unlock);
  for (const x of t.trainings) for (const s of x.steps.filter(s => s.type === 'song')) {
    assert.ok(songs.has(s.song), `${x.id}: нет песни ${s.song}`);
    assert.equal(s.perform, true, `${x.id}: выступление`);
    if (s.bars) assert.ok(s.bars[1] < songs.get(s.song).bars[s.level].length, `${x.id}: bars за пределами`);
  }
  // id реплик тренировок не пересекаются с уроками и общими
  const seen = new Set([...voiceLines(common), ...lessons.flatMap(l => voiceLines(l.data))].map(l => l.id));
  for (const l of voiceLines(t)) { assert.ok(!seen.has(l.id), l.id); seen.add(l.id); }
});
test('этюды: kind etude, пустой аккомпанемент, ≥ 10 нот или петля, на реальных этюдах', () => {
  const files = songFiles.filter(f => f.startsWith('etude-'));
  assert.ok(files.length >= 8);
  for (const f of files) {
    const j = read(`app/content/songs/${f}`);
    assert.equal(f, `${j.id}.json`);
    assert.equal(j.kind, 'etude', f);
    assert.deepEqual(j.accompaniment, { melody: null, melodyShift: 0, bass: false, pad: null }, f);
    assert.ok(timeline(songs.get(j.id), 'green').events.length >= 10, `${f}: мало нот`);
  }
});

// ---- ограничения для тренировок и этюдов (раунд 1) ----
import { tempoLadder } from '../app/js/core/perform.js';
test('тренировки: длительность ≤ minutes·60·1,25, реплики ≤ 140, темпы и лесенки ≤ 80', () => {
  const t = read('app/content/trainings.json');
  for (const x of t.trainings) {
    const sec = estimateSeconds({ steps: x.steps }, songs);
    assert.ok(sec <= x.minutes * 60 * 1.25, `${x.id}: ${Math.round(sec)} с при minutes ${x.minutes}`);
    for (const l of voiceLines(x)) assert.ok(l.text.length <= 140, `${l.id}: ${l.text.length} символов`);
    for (const s of x.steps.filter(s => s.type === 'song')) {
      const tempo = s.tempo ?? songs.get(s.song).tempo[s.level];
      const rungs = s.ladder ?? tempoLadder(tempo);
      assert.ok(Math.max(tempo, ...rungs) <= 80, `${x.id}: темп/лесенка выше 80`);
    }
  }
});
test('этюды: темп ≤ 80, такты сходятся с размером, только открытые струны', () => {
  for (const f of songFiles.filter(f => f.startsWith('etude-'))) {
    const j = read(`app/content/songs/${f}`);
    for (const [lv, v] of Object.entries(j.tempo)) assert.ok(v <= 80, `${f}: tempo.${lv} = ${v}`);
    for (const [lv, bars] of Object.entries(j.bars)) bars.forEach((bar, i) => {
      const sum = bar.reduce((a, n) => a + n.d, 0);
      if (!(j.pickup && i === 0)) assert.ok(Math.abs(sum - j.meter[0]) < 1e-9, `${f} ${lv} такт ${i}: ${sum}`);
      for (const n of bar) if (!n.rest) for (const sf of [].concat(n.sf)) assert.match(sf, /^[1-6]-0$/, `${f}: ${sf}`);
    });
  }
});

test('разминка «Якорь» в Z4–Z10: сразу после проверки струн, до первой песни с ладами', () => {
  for (let i = 4; i <= 10; i++) {
    const steps = read(`app/content/lessons/Z${i}.json`).steps;
    const cs = steps.findIndex((s) => s.type === 'checkStrings');
    const w = steps[cs + 1];
    assert.equal(w?.type, 'fingers', `Z${i}: за проверкой струн — разминка`);
    assert.equal(w.drill, 'anchor'); assert.equal(w.block, 'warmup'); assert.equal(w.seconds, i === 9 ? 20 : 30, 'Z9 — генеральная репетиция, урок и так длинный'); assert.equal(w.prompt, undefined, 'реплика общая (common.fingers.anchorWarmup)');
    assert.deepEqual(w.pairs, [['2-1', '2-3'], ['1-1', '1-3']]);
    assert.equal(w.after, 'Z11', 'разминка — только после урока «Свой палец», где «Якорь» объясняют (папа, 19.12)');
    const firstFret = steps.findIndex((s) => s.type === 'song' && s.level !== 'green');
    assert.ok(cs + 1 < firstFret, `Z${i}: разминка до первой песни с ладами`);
  }
});

test('урок Z11 «Свой палец — свой лад»: сразу после Z3 в порядке и на Зимней планете', () => {
  const pl = read('app/content/planets.json');
  assert.equal(pl.order[pl.order.indexOf('Z3') + 1], 'Z11');
  const zima = pl.planets.find((p) => p.id === 'zima').lessons;
  assert.equal(zima[zima.indexOf('Z3') + 1], 'Z11');
});

test('урок Z11: анимация, четыре ролика папы, лесенка и якорь на 2-й и 1-й струне, картинки есть', () => {
  const z = read('app/content/lessons/Z11.json');
  assert.equal(z.planet, 'zima'); assert.equal(z.kind, 'new');
  const vids = z.steps.filter((s) => s.type === 'video').map((s) => `${s.platform}/${s.videoId}/${s.seconds}`);
  assert.deepEqual(vids, ['youtube/quCS9bWTGxo/94', 'rutube/0d8ffe11f71423feedfa161327b9879f/126', 'youtube/UaglmxKxh9E/300', 'rutube/5fe98a711037e9184d8487321e369c5b/193']);
  assert.deepEqual(z.steps.find((s) => s.type === 'press').scenes.map((s) => s.id), ['rule', 'shape', 'spot']);
  const drills = z.steps.filter((s) => s.type === 'fingers').map((s) => (s.drill === 'ladder' ? `ladder:${s.string}` : `anchor:${s.pairs[0].join('/')}`));
  assert.deepEqual(drills, ['ladder:2', 'ladder:1', 'anchor:2-1/2-3', 'anchor:1-1/1-3']);
  for (const src of z.steps.map((s) => s.show?.kind === 'sprite' && s.show.src).filter(Boolean)) assert.ok(existsSync(`app/assets/${src}.webp`), src);
  assert.equal(z.steps.at(-1).type, 'finish');
});
