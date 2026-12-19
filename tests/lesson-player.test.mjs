import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateLesson } from '../app/js/core/lesson.js';
import { makeProgress } from '../app/js/store/app-progress.js';
import { embedUrl } from '../app/js/steps/video.js';

// ---- минимальный DOM, достаточный для playLesson
const made = [];
class FakeEl {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.listeners = {}; this.style = {}; this.dataset = {}; this.children = []; this.hidden = false; this.textContent = ''; this.offsetWidth = 0;
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; made.push(this); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  append(...k) { this.children.push(...k); }
  replaceChildren(...k) { this.children = k; }
  remove() {}
  querySelector() { return new FakeEl('x'); }
  getBoundingClientRect() { return {}; }
}
globalThis.document = { createElement: (t) => new FakeEl(t), createElementNS: (n, t) => new FakeEl(t) };
const { playLesson } = await import('../app/js/ui/lesson-player.js');

function storage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; }
const line = (t) => ({ id: 'C-x-1', text: t });
function makeApp(lesson) {
  const progress = makeProgress(storage());
  return {
    progress, silent: true, dev: false, today: () => '2026-12-12',
    content: {
      lesson: async () => lesson,
      common: { idle: [line('a')], levelUp: [line('l')], planetDone: [line('p')], stepFailed: line('f') },
      planets: { planets: [{ id: 'pl', lessons: ['X1', 'X9'] }, { id: 'solo', lessons: ['Y1'] }] },
    },
    voice: { stop() {} },
    akkordiy: { pose() {}, say: async () => {}, clear() {} },
  };
}
const lesson = (types) => ({ id: 'X1', planet: 'pl', title: 't', kind: 'new', steps: types.map((t) => ({ type: t, block: 'ritual' })) });
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('полный проход: setCurrent перед каждым шагом, звёзды по оценкам, completeLesson один раз', async () => {
  const app = makeApp(lesson(['a', 'b', 'finish']));
  const seen = [];
  const scores = { a: 1, b: 0.5, finish: null };
  const loadStep = (type) => ({ run: async () => { seen.push(app.progress.get().current.step); return { score: scores[type] }; } });
  const res = await playLesson('X1', { el: new FakeEl('div'), fromStep: 0, loadStep }, app);
  assert.deepEqual(seen, [0, 1, 2]);
  assert.equal(res.left, false);
  assert.equal(res.stars, 2); // среднее 0.75
  assert.equal(app.progress.get().done.X1.stars, 2);
  assert.equal(app.progress.get().current, null);
  assert.equal(res.planetId, null); // на планете остался X9
});

test('последний урок планеты: награда ждёт «Дальше», planetId отдаётся', async () => {
  made.length = 0;
  const app = makeApp(lesson(['a', 'finish']));
  const p = playLesson('Y1', { el: new FakeEl('div'), loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app);
  await tick(50);
  made.find((e) => String(e.className).includes('lp-next')).onclick();
  const res = await p;
  assert.equal(res.planetId, 'solo');
});

test('«Домой» во время награды: left, а не планета', async () => {
  made.length = 0;
  const app = makeApp(lesson(['a', 'finish']));
  const p = playLesson('Y1', { el: new FakeEl('div'), loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app);
  await tick(50);
  made.find((e) => e.attrs['aria-label'] === 'Домой').listeners.click[0]();
  const res = await p;
  assert.equal(res.left, true);
  assert.equal(res.planetId, null);
});

test('выход раньше конца: completeLesson не вызывается, current остаётся', async () => {
  made.length = 0;
  const app = makeApp(lesson(['a', 'hang', 'finish']));
  const loadStep = (type) => ({ run: () => (type === 'hang' ? new Promise(() => {}) : Promise.resolve({ score: 1 })) });
  const p = playLesson('X1', { el: new FakeEl('div'), loadStep }, app);
  await tick();
  made.find((e) => e.attrs['aria-label'] === 'Домой').listeners.click[0]();
  const res = await p;
  assert.equal(res.left, true);
  assert.deepEqual(app.progress.get().done, {});
  assert.deepEqual(app.progress.get().current, { lessonId: 'X1', step: 1, scores: [1], fp: '3:hang' });
});

test('отмена через AbortSignal завершает playLesson', async () => {
  const app = makeApp(lesson(['hang', 'finish']));
  const ac = new AbortController();
  const p = playLesson('X1', { el: new FakeEl('div'), signal: ac.signal, loadStep: () => ({ run: () => new Promise(() => {}) }) }, app);
  await tick();
  ac.abort();
  const res = await p;
  assert.equal(res.left, true);
  assert.deepEqual(app.progress.get().done, {});
});

test('продолжение: оценки пройденных шагов берутся из current', async () => {
  const app = makeApp(lesson(['a', 'b', 'finish']));
  app.progress.update((s) => ({ ...s, current: { lessonId: 'X1', step: 1, scores: [0.2], fp: '3:b' } }));
  const loadStep = () => ({ run: async () => ({ score: 1 }) });
  const res = await playLesson('X1', { el: new FakeEl('div'), fromStep: 1, loadStep }, app);
  assert.equal(res.stars, 2); // (0.2 + 1) / 2 = 0.6; без оценок из прошлого было бы 3
});

test('упавший шаг пропускается и не считается в звёзды', async () => {
  const app = makeApp(lesson(['boom', 'a', 'finish']));
  const loadStep = (t) => ({ run: async () => { if (t === 'boom') throw new Error('x'); return { score: 1 }; } });
  const orig = console.error; console.error = () => {};
  const res = await playLesson('X1', { el: new FakeEl('div'), loadStep }, app);
  console.error = orig;
  assert.equal(res.stars, 3);
});

test('dev-фикстура не оставляет следов в прогрессе', async () => {
  const app = makeApp(lesson(['a', 'finish']));
  const loadStep = () => ({ run: async () => ({ score: 1 }) });
  await playLesson('X1', { el: new FakeEl('div'), loadStep, dev: true }, app);
  assert.deepEqual(app.progress.get().done, {});
  assert.equal(app.progress.get().xp, 0);
  assert.equal(app.progress.get().current, null);
});

test('embedUrl: start только у YouTube', () => {
  assert.equal(embedUrl({ platform: 'rutube', videoId: 'abc', startSec: 30 }), 'https://rutube.ru/play/embed/abc');
  assert.equal(embedUrl({ platform: 'youtube', videoId: 'abc', startSec: 30 }), 'https://www.youtube-nocookie.com/embed/abc?start=30');
  assert.equal(embedUrl({ platform: 'youtube', videoId: 'abc' }), 'https://www.youtube-nocookie.com/embed/abc?start=0');
});

test('фикстура T1 проходит validateLesson', () => {
  const t1 = JSON.parse(readFileSync(new URL('./fixtures/T1.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateLesson(t1, { sprites: new Set(['crew/boy_wave']) }), []);
});

test('гриф: нажатия чередуют «гриф» и «лады»', async () => {
  const { nextNeckPart } = await import('../app/js/ui/visuals/guitar.js');
  assert.equal(nextNeckPart(null), 'neck');
  assert.equal(nextNeckPart('neck'), 'frets');
  assert.equal(nextNeckPart('frets'), 'neck');
  assert.equal(nextNeckPart('body'), 'neck');
});

test('ui.layout: wide на время шага, после шага и после отмены — normal; ui.lesson и info.from доступны', async () => {
  const app = makeApp(lesson(['a', 'b', 'finish']));
  const el = new FakeEl('div');
  const seen = [];
  const loadStep = (type) => ({ run: async (stage, step, a, ui) => {
    seen.push([type, el.dataset.layout ?? null, ui.lesson.steps.length, ui.info.from]);
    if (type === 'a') ui.layout('wide');
    seen.push([type, 'after-call', el.dataset.layout]);
    return { score: null };
  } });
  await playLesson('X1', { el, fromStep: 1, loadStep }, app);
  assert.deepEqual(seen[0], ['b', null, 3, 1]); // урок открыт с шага 1: шаг a не запускался
  const app2 = makeApp(lesson(['a', 'finish']));
  const el2 = new FakeEl('div');
  const seen2 = [];
  await playLesson('X1', { el: el2, fromStep: 0, loadStep: (t) => ({ run: async (s, st, a, ui) => { if (t === 'a') { ui.layout('wide'); seen2.push(el2.dataset.layout); } else seen2.push(el2.dataset.layout); return { score: null }; } }) }, app2);
  assert.deepEqual(seen2, ['wide', 'normal']);
});

// ---------- песня вне урока (inline): прогресс не трогаем ----------
const seeded = () => {
  const app = makeApp(lesson(['a']));
  app.content.lesson = async () => { throw new Error('inline не должен грузить урок'); };
  app.progress.update((s) => ({ ...s, current: { lessonId: 'Z3', step: 4, scores: [1] }, done: { K1: { stars: 2 } }, xp: 10, days: ['2026-12-01'] }));
  return app;
};
const snap = (app) => { const s = app.progress.get(); return JSON.stringify({ c: s.current, d: s.done, x: s.xp, y: s.days }); };
const inline = { id: 'S-x', steps: [{ type: 'song', block: 'game' }] };

test('inline: конец шага — left, прогресс (current/done/xp/days) не меняется, чужой current жив', async () => {
  const app = seeded(); const before = snap(app);
  const res = await playLesson('S-x', { el: new FakeEl('div'), inline, loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app);
  assert.equal(res.left, true);
  assert.equal(snap(app), before);
});
test('inline: «◀ Песни» — left, прогресс цел', async () => {
  made.length = 0;
  const app = seeded(); const before = snap(app);
  const p = playLesson('S-x', { el: new FakeEl('div'), inline, loadStep: () => ({ run: () => new Promise(() => {}) }) }, app);
  await tick();
  made.find((e) => e.textContent === '◀ Песни').listeners.click[0]();
  const res = await p;
  assert.equal(res.left, true);
  assert.equal(snap(app), before);
});
test('inline: отмена сигналом — left, прогресс цел', async () => {
  const app = seeded(); const before = snap(app);
  const ac = new AbortController();
  const p = playLesson('S-x', { el: new FakeEl('div'), inline, signal: ac.signal, loadStep: () => ({ run: () => new Promise(() => {}) }) }, app);
  await tick(); ac.abort();
  const res = await p;
  assert.equal(res.left, true);
  assert.equal(snap(app), before);
});
test('inline: упавший шаг — left, прогресс цел', async () => {
  const app = seeded(); const before = snap(app);
  const orig = console.error; console.error = () => {};
  const res = await playLesson('S-x', { el: new FakeEl('div'), inline, loadStep: () => ({ run: async () => { throw new Error('x'); } }) }, app);
  console.error = orig;
  assert.equal(res.left, true);
  assert.equal(snap(app), before);
});

test('«Аккордий настраивает уши»: перед первым шагом с микрофоном — всегда; дальше — пока не сошёлся, не больше 2 раз; не перед «say» и не в наушниках', async () => {
  const run = async (aec, types, { converges = true, talking = 0 } = {}) => {
    const app = makeApp(lesson(types));
    const log = [];
    let talk = talking;
    app.akkordiy.say = async (l) => { log.push(`say:${l.text}`); };
    Object.defineProperty(app.akkordiy, 'talking', { get: () => (talk > 0 ? (talk--, true) : false) });
    app.content.common.tuneEars = line('Тсс!');
    app.mic = { aecState: () => aec, isListening: false, tuning: (v) => log.push(`tuning:${v}`) };
    app.audio = { ctx: { currentTime: 0 }, synth: { whoosh: () => { log.push('whoosh'); if (converges) aec.converged = true; return 0.01; } } };
    const loadStep = (type) => ({ run: async () => { log.push(type); return { score: 1 }; } });
    await playLesson('X1', { el: new FakeEl('div'), loadStep }, app);
    return log;
  };
  const W = ['tuning:true', 'say:Тсс!', 'whoosh', 'tuning:false'];
  assert.deepEqual(await run({ active: true, converged: false }, ['say', 'play', 'echo']), ['say', ...W, 'play', 'echo'], 'после «вжуха» сошёлся — дальше без него');
  assert.deepEqual(await run({ active: true, converged: true }, ['say', 'play', 'echo']), ['say', ...W, 'play', 'echo'], 'сошёлся — всё равно в начале урока (ребёнок молчит, фильтр освежается)');
  assert.deepEqual(await run({ active: false, converged: false }, ['play']), ['play'], 'наушники/без микрофона — без «вжуха»');
  assert.deepEqual(await run({ active: true, converged: false }, ['play', 'echo', 'play', 'ear'], { converges: false }), [...W, 'play', ...W, 'echo', 'play', 'ear'], 'не сходится — не больше двух раз за урок');
  assert.deepEqual(await run({ active: true, converged: true }, ['play'], { talking: 3 }), [...W, 'play'], 'прежняя реплика договаривается до «вжуха» (без обрыва)');
  assert.deepEqual(await run({ active: true, converged: false }, ['say', 'fingers']), ['say', ...W, 'fingers'], '«Свой палец» слушает микрофон — уши настраиваются и перед ним');
});

test('«Аккордий настраивает уши»: «Назад»/выход во время настройки — сразу, шаг не запускается, окно настройки закрыто', async () => {
  made.length = 0;
  const app = makeApp(lesson(['play', 'finish']));
  const log = [];
  app.akkordiy.say = () => new Promise(() => {}); // реплика «не кончается»
  app.content.common.tuneEars = line('Тсс!');
  app.mic = { aecState: () => ({ active: true, converged: false }), isListening: false, tuning: (v) => log.push(`tuning:${v}`) };
  app.audio = { ctx: { currentTime: 0 }, synth: { whoosh: () => { log.push('whoosh'); return 0.01; } } };
  const loadStep = (type) => ({ run: async () => { log.push(type); return { score: 1 }; } });
  const p = playLesson('X1', { el: new FakeEl('div'), loadStep }, app);
  await tick(50);
  made.find((e) => e.attrs['aria-label'] === 'Домой').listeners.click[0]();
  const res = await Promise.race([p, tick(500).then(() => 'hang')]);
  assert.notEqual(res, 'hang', 'выход не ждёт конца настройки');
  assert.equal(res.left, true);
  await tick(20);
  assert.deepEqual(log, ['tuning:true', 'tuning:false'], 'шаг не запускался, «вжуха» не было, окно закрыто');
});
// ---------- папин пропуск шага ----------
const withKids = (root, pred, out = []) => { if (root && typeof root === 'object') { if (pred(root)) out.push(root); (root.children ?? []).forEach((k) => withKids(k, pred, out)); } return out; };
const btnByText = (text) => made.filter((e) => e.textContent === text || e.children.includes(text)).at(-1);

test('папин пропуск: кнопка есть в уроке, замок, шаг отменяется (score null), урок идёт дальше и сохраняет прогресс', async () => {
  made.length = 0;
  const realRandom = Math.random; Math.random = () => 0; // вопрос 7 × 8 = 56
  try {
    const app = makeApp(lesson(['a', 'b', 'finish']));
    const log = [];
    const loadStep = (type) => ({ run: async (stage, step, a, ui) => {
      log.push(`start ${type}`);
      if (type === 'a') { ui.showDadTip('t'); ui.later(5000, () => log.push('timer')); ui.onCancel(() => log.push('cleanup a')); return new Promise(() => {}); }
      return { score: 1 };
    } });
    const el = new FakeEl('div');
    const p = playLesson('X1', { el, loadStep }, app);
    await tick();
    made.find((e) => e.children.includes('👨 Папе')).listeners.click[0]();
    const skip = btnByText('⏭ Пропустить шаг');
    assert.ok(skip, 'кнопка пропуска в панели папы');
    skip.listeners.click[0]();
    await tick(5);
    assert.deepEqual(log, ['start a'], 'без ответа на замок шаг не отменён');
    for (const k of ['5', '6', '✓']) btnByText(k).listeners.click[0]();
    const res = await p;
    assert.deepEqual(log.slice(0, 3), ['start a', 'cleanup a', 'start b']);
    assert.equal(res.left, false);
    assert.equal(app.progress.get().done.X1.stars, 3); // a пропущен (null), b = 1, finish = 1
    await tick(5);
    assert.ok(!log.includes('timer'), 'таймер отменённого шага не сработал');
  } finally { Math.random = realRandom; }
});

test('папин пропуск: неверный ответ не пропускает; в inline-уроке кнопки нет', async () => {
  made.length = 0;
  const realRandom = Math.random; Math.random = () => 0;
  try {
    const app = makeApp(lesson(['a', 'finish']));
    const log = [];
    const p = playLesson('X1', { el: new FakeEl('div'), loadStep: (t) => ({ run: async () => { log.push(t); return t === 'a' ? new Promise(() => {}) : { score: 1 }; } }) }, app);
    await tick();
    made.find((e) => e.children.includes('👨 Папе')).listeners.click[0]();
    btnByText('⏭ Пропустить шаг').listeners.click[0]();
    btnByText('1').listeners.click[0](); btnByText('✓').listeners.click[0]();
    await tick();
    assert.deepEqual(log, ['a']);
    made.find((e) => e.textContent === '🏠' || e.attrs['aria-label'] === 'Домой').listeners.click[0]();
    await p;
    // inline
    made.length = 0;
    const app2 = seeded(); const p2 = playLesson('S-x', { el: new FakeEl('div'), inline, loadStep: () => ({ run: () => new Promise(() => {}) }) }, app2);
    await tick();
    const dad = made.find((e) => e.children.includes('👨 Папе'));
    dad.listeners.click[0]();
    assert.equal(btnByText('⏭ Пропустить шаг'), undefined);
    made.find((e) => e.textContent === '◀ Песни').listeners.click[0]();
    await p2;
  } finally { Math.random = realRandom; }
});

// ---------- тренировки: ui.info.training ----------
test('inline-тренировка: ui.info.training берётся из opts.training, а шаг `_training` важнее; конец — finished и scores', async () => {
  const app = seeded();
  const seen = [];
  const inl = { id: 'T-day', steps: [{ type: 'a', block: 'game', _training: 't02' }, { type: 'b', block: 'game' }] };
  const res = await playLesson('T-day', { el: new FakeEl('div'), inline: inl, training: 't01', loadStep: () => ({ run: async (s, st, a, ui) => { seen.push(ui.info.training); return { score: 0.9 }; } }) }, app);
  assert.deepEqual(seen, ['t02', 't01']);
  assert.equal(res.finished, true);
  assert.deepEqual(res.scores, [0.9, 0.9]);
  const none = [];
  await playLesson('S-x', { el: new FakeEl('div'), inline, loadStep: () => ({ run: async (s, st, a, ui) => { none.push(ui.info.training); return { score: 1 }; } }) }, app);
  assert.deepEqual(none, [null]);
});

test('продолжение: устаревший current (урок переписан или нет отпечатка) → урок с шага 0', async () => {
  const run = async (cur, fromStep) => {
    const app = makeApp(lesson(['a', 'b', 'c', 'finish']));
    app.progress.update((st) => ({ ...st, current: cur }));
    const seen = [];
    await playLesson('X1', { el: new FakeEl('div'), fromStep, loadStep: () => ({ run: async () => { seen.push(app.progress.get().current.step); return { score: 1 }; } }) }, app);
    return seen;
  };
  const { stepFingerprint } = await import('../app/js/core/lesson-flow.js');
  const steps = lesson(['a', 'b', 'c', 'finish']).steps;
  assert.deepEqual(await run({ lessonId: 'X1', step: 2, scores: [1, 1], fp: stepFingerprint(steps, 2) }, 2), [2, 3]);
  assert.deepEqual(await run({ lessonId: 'X1', step: 2, scores: [1, 1] }, 2), [0, 1, 2, 3]); // старое сохранение без fp
  assert.deepEqual(await run({ lessonId: 'X1', step: 2, scores: [1, 1], fp: '23:c' }, 2), [0, 1, 2, 3]);
});

// ---- новость корабля после урока (core/ship.js → news)
const SHIP = { parts: [{ id: 'p1', title: 'Бортовой колокол' }, { id: 'p2', title: 'Носовые огни' }], decor: [{ id: 'wall-poster', title: 'Рок-постер', slot: 'wall', need: 1 }] };
const N = { part: line('почини'), decor: line('вещь'), musician: { drums: line('Тактик тут') } };
function shipApp(planet) {
  const app = makeApp(lesson(['a', 'finish'])), said = []; app.content.ship = SHIP; app.content.common.news = N; app.content.planets.planets = [planet]; app.akkordiy.say = async (l) => { said.push(l.text); }; return { app, said };
}
const finishLesson = async (app, id) => { made.length = 0; const p = playLesson(id, { el: new FakeEl('div'), loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app); await tick(50); made.find((e) => String(e.className).includes('lp-next'))?.onclick?.(); return p; };
const shown = () => made.filter((e) => /(^| )lp-news( |$)/.test(String(e.className)));
test('после нового урока — одна новость: починенная деталь с названием и реплика', async () => {
  const { app, said } = shipApp({ id: 'r', musician: 'drums', lessons: ['X1', 'X9'] }); await finishLesson(app, 'X1'); assert.equal(shown().length, 1); assert.ok(made.some((e) => e.children.includes('Бортовой колокол'))); assert.ok(said.includes('почини'));
});
test('планета пройдена — новость о музыканте важнее детали', async () => {
  const { app, said } = shipApp({ id: 'r', musician: 'drums', lessons: ['X1'] }); const res = await finishLesson(app, 'X1'); assert.equal(shown().length, 1); assert.ok(said.includes('Тактик тут')); assert.equal(said.includes('почини'), false); assert.equal(res.planetId, 'r');
});
test('повтор пройденного урока новостей не даёт; без данных корабля урок кончается как раньше', async () => {
  const { app } = shipApp({ id: 'k', lessons: ['X1', 'X9'] }); await finishLesson(app, 'X1'); assert.equal(shown().length, 1); await finishLesson(app, 'X1'); assert.equal(shown().length, 0);
});

// ---------- длительность занятия ----------
const blocks = (list) => ({ id: 'X1', planet: 'pl', title: 't', kind: 'new', steps: list.map((b, i) => ({ type: `s${i}`, block: b })) });
const restApp = (sessionMin) => { const app = makeApp(blocks(['ritual', 'new', 'new', 'game', 'final'])); app.said = []; app.akkordiy.say = async (l) => { app.said.push(l.id); }; app.content.common.rest = { offer: { id: 'C-rest-offer', text: 'a' }, bye: { id: 'C-rest-bye', text: 'b' } }; app.progress.update((s) => ({ ...s, settings: { ...s.settings, sessionMin } })); return app; };
const button = (text) => made.filter((e) => e.tag === 'button' && e.children.flat().some((c) => String(c?.textContent ?? c).includes(text))).at(-1);
test('время занятия вышло: на границе частей урока предлагаем отдых, «на сегодня всё» сохраняет место', async () => {
  for (const go of [false, true]) {
    made.length = 0; const app = restApp(5), ran = []; app.session = { startMs: Date.now() - 6 * 60000, lastMs: Date.now(), asked: false };
    const p = playLesson('X1', { el: new FakeEl('div'), fromStep: 0, loadStep: (type) => ({ run: async () => { ran.push(type); return { score: 1 }; } }) }, app);
    const t0 = Date.now(); while (!button('На сегодня всё') && Date.now() - t0 < 2000) await tick(10);
    assert.deepEqual(ran, ['s0'], 'первая часть сыграна, вторая ждёт'); button(go ? 'Ещё немного' : 'На сегодня всё').listeners.click[0](); const res = await p;
    if (go) { assert.equal(res.left, false); assert.equal(ran.length, 5, 'второй раз за занятие не спрашиваем'); }
    else { assert.equal(res.left, true); const cur = app.progress.get().current; assert.deepEqual([cur.lessonId, cur.step, cur.scores], ['X1', 1, [1]]); assert.deepEqual(app.said, ['C-rest-offer', 'C-rest-bye']); }
  }
});
test('время не вышло — не мешаем', async () => { made.length = 0; const app = restApp(15); await playLesson('X1', { el: new FakeEl('div'), fromStep: 0, loadStep: () => ({ run: async () => ({ score: 1 }) }) }, app); assert.equal(button('На сегодня всё'), undefined); });

test('верхнего «Ещё раз» нет: шаг заново — в панели папы (без замка) и клавишей R', async () => {
  made.length = 0;
  const app = makeApp(lesson(['a', 'finish']));
  const log = [];
  const p = playLesson('X1', { el: new FakeEl('div'), loadStep: (t) => ({ run: async (stage, step, a, ui) => { log.push(t); ui.onCancel(() => log.push(`cleanup ${t}`)); return t === 'a' ? new Promise(() => {}) : { score: 1 }; } }) }, app);
  await tick();
  assert.equal(made.some((e) => e.tag === 'button' && e.children.includes('🔁 Ещё раз')), false, 'верхней кнопки нет');
  made.find((e) => e.children.includes('👨 Папе')).listeners.click[0]();
  const again = btnByText('🔁 Шаг заново'); assert.ok(again, 'в панели папы');
  again.listeners.click[0](); await tick(5);
  assert.deepEqual(log, ['a', 'cleanup a', 'a'], 'шаг начался заново без замка');
  made.find((e) => e.textContent === '🏠' || e.attrs['aria-label'] === 'Домой').listeners.click[0]();
  await p;
});

test('шаг с after: урок не пройден — шага нет (и уши перед ним не настраиваются); пройден — есть', async () => {
  const mkLesson = () => ({ ...lesson(['say', 'fingers', 'finish']), steps: [{ type: 'say', block: 'ritual' }, { type: 'fingers', block: 'warmup', after: 'Z11' }, { type: 'finish', block: 'final' }] });
  const play = async (done) => {
    const app = makeApp(mkLesson());
    if (done) app.progress.update((s) => ({ ...s, done: { ...s.done, Z11: { stars: 3 } } }));
    const seen = [];
    await playLesson('X1', { el: new FakeEl('div'), loadStep: (type) => ({ run: async () => { seen.push(type); return { score: 1 }; } }) }, app);
    return seen;
  };
  assert.deepEqual(await play(false), ['say', 'finish']);
  assert.ok((await play(true)).includes('fingers'));
});
