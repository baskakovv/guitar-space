// Сцена песни целиком: отметки, серия, тепло, «Жду», рост грифа, размер, покой (app/js/ui/scene/scene.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, textOf, findAll } from './fixtures/fake-dom.mjs';
import { fakeCanvas, fakeMakeCanvas } from './fixtures/fake-canvas.mjs';
import { sfToMidi, midiToName } from '../app/js/core/notes.js';
import { createSongScene } from '../app/js/ui/scene/scene.js';
import { fingerStyle } from '../app/js/ui/visuals/finger-style.js';
import { createFpsGuard } from '../app/js/ui/scene/fps-guard.js';
import { SPACE } from '../app/js/ui/scene/theme.js';

const ev = (beat, sf, durBeats = 1) => { const list = [].concat(sf); return { beat, durBeats, sf: list, midis: list.map(sfToMidi) }; };
const E = [ev(2, '1-0'), ev(3, '2-3'), ev(4, '2-1'), ev(5, '2-1'), ev(6, '3-2'), ev(7, '1-0'), ev(8, '1-3'), ev(9, '1-0'), ev(10, '2-1'), ev(11, '1-0'), ev(12, '1-1'), ev(13, '1-0')];
const TL = { events: E, beatsPerBar: 2, countInBeats: 2, totalBeats: 14, firstBarNo: 1, fingers: E.map(() => 'i') };

function make(opts = {}) {
  fakeDom();
  const size = { width: 1280, height: 620 }, main = fakeCanvas(), log = { heat: [], streak: [], layout: 0 };
  const host = document.createElement('div'); host.getBoundingClientRect = () => ({ ...size });
  let t = 0, queue = [], asked = 0;
  const env = { now: () => t, raf: (f) => { queue.push(f); return ++asked; }, caf: () => { queue = []; }, canvas: () => ({ canvas: main.canvas, ctx: main.ctx }), makeCanvas: fakeMakeCanvas, calm: false, search: '', ...opts.env };
  const { env: _e, ...rest } = opts; void _e;
  const sc = createSongScene(host, { neck: true, frets: 5, showFingers: true, onHeat: (k) => log.heat.push(k), onStreak: (n) => log.streak.push(n), onLayout: () => { log.layout++; }, ...rest, env });
  const tick = (ms) => { const end = t + ms; while (t < end) { t = Math.min(end, t + 16); const q = queue; queue = []; q.forEach((f) => f(t)); } };
  const hz = (rate, ms) => { const end = t + ms; while (t < end) { t += 1000 / rate; const q = queue; queue = []; q.forEach((f) => f(t)); } };
  return { sc, host, main, log, size, tick, hz, env, asked: () => asked, pending: () => queue.length, texts: () => main.texts.map((x) => x.t), strokes: (c) => main.calls.filter((x) => x === `stroke:${c}`).length, d: sc.el.dataset };
}

test('песня: ошибка без подписи и без метки на грифе; разучивание: «Не та: слышу до» и ✕ на месте услышанной', () => {
  const a = make(); a.sc.load(TL); a.sc.update(2); a.sc.mark(0, 'wrong', { heard: 60 }); a.tick(64);
  assert.equal(a.texts().some((t) => /Не та/.test(t)), false); assert.equal(a.strokes(SPACE.no), 1, 'только обод самой ноты');
  const b = make(); b.sc.learn(true, { instant: true }); b.sc.load(TL); b.sc.update(2); b.sc.mark(0, 'wrong', { heard: 60 }); b.tick(64);
  assert.ok(b.texts().includes('Не та: слышу до')); assert.equal(b.strokes(SPACE.no), 2, 'обод ноты и ✕ на грифе');
  b.tick(1500); assert.equal(b.texts().some((t) => /Не та/.test(t)), false, 'плашка гаснет');
  assert.deepEqual([b.d.wrongs, b.d.view, a.d.view], ['1', 'learn', 'song']);
});
test('без высоты — просто «Не та»; нота нигде на грифе — плашка без метки', () => {
  const a = make(); a.sc.learn(true, { instant: true }); a.sc.load(TL); a.sc.update(2);
  a.sc.mark(0, 'wrong'); a.tick(64); assert.ok(a.texts().includes('Не та')); assert.equal(a.strokes(SPACE.no), 1);
  a.sc.mark(0, null); a.sc.mark(0, 'wrong', { heard: 30 }); a.tick(64);
  assert.ok(a.texts().includes('Не та: слышу фа-диез')); assert.equal(a.strokes(SPACE.no), 1);
});
test('hit после miss: нота верная, misses 0, hits 1', () => {
  const a = make(); a.sc.load(TL); a.sc.mark(0, 'miss'); assert.deepEqual([a.d.hits, a.d.misses], ['0', '1']);
  a.sc.mark(0, 'hit'); assert.deepEqual([a.d.hits, a.d.misses, a.d.streak], ['1', '0', '1']);
});
test('quiet: перекраска по итогу не трогает серию и не зовёт onStreak; тепло пересчитано', () => {
  const a = make(); a.sc.load(TL); for (let i = 0; i < 4; i++) a.sc.mark(i, 'hit');
  a.log.heat.length = 0;
  a.sc.mark(4, 'hit', { quiet: true }); a.sc.mark(0, 'wrong', { quiet: true });
  assert.deepEqual([a.d.streak, a.log.streak.length], ['4', 0]); assert.deepEqual([a.d.hits, a.d.wrongs], ['4', '1']);
  assert.equal(a.log.heat.at(-1), 4 / 12);
});
test('quiet: нота сразу в итоговом виде, без проявления; живая отметка проявляется', () => {
  const alphaAt = (a) => a.main.texts.find((t) => t.t === '0' && Math.abs(t.x - a.sc.layout().nowX) < 2 && t.y > a.sc.layout().lane.y).alpha;
  const a = make({ showFingers: false }); a.sc.load(TL); a.sc.mark(0, 'miss', { quiet: true }); a.sc.update(2); assert.ok(Math.abs(alphaAt(a) - 0.32) < 1e-9);
  const b = make({ showFingers: false }); b.sc.load(TL); b.sc.mark(0, 'miss'); b.sc.update(2); assert.equal(alphaAt(b), 1);
});
test('серия: onStreak на 5 и 10; ошибка и пропуск обнуляют; повтор того же исхода не считается дважды', () => {
  const a = make(); a.sc.load(TL); for (let i = 0; i < 10; i++) { a.sc.mark(i, 'hit'); a.sc.mark(i, 'hit'); }
  assert.deepEqual(a.log.streak, [5, 10]); assert.equal(a.d.streak, '10');
  a.sc.mark(10, 'miss'); assert.equal(a.d.streak, '0'); a.sc.mark(11, 'hit'); a.sc.mark(11, 'wrong'); assert.equal(a.d.streak, '0');
});
test('load: новый круг чистый, learn остаётся, onHeat(0), рост не прыгает', () => {
  const a = make(); a.sc.load(TL); a.sc.learn(true); a.tick(500); a.sc.mark(0, 'hit'); a.sc.mark(1, 'wrong', { heard: 60 });
  a.sc.load(TL);
  assert.deepEqual([a.d.hits, a.d.wrongs, a.d.streak, a.d.view], ['0', '0', '0', 'learn']); assert.equal(a.log.heat.at(-1), 0);
  a.sc.update(0); assert.equal(a.sc.layout().grow, 1); assert.equal(a.texts().some((t) => /Не та/.test(t)), false, 'плашка прошлого круга не тянется');
});
test('цели: во время игры по доле, в «Жду» по номеру ноты; после конца пусто', () => {
  const a = make(); a.sc.load(TL); a.sc.update(3.6); assert.deepEqual([a.d.now, a.d.next], ['2-1', '3-2']);
  a.sc.wait(1); assert.deepEqual([a.d.now, a.d.next], ['2-3', '2-1']);
  a.sc.wait(E.length); assert.deepEqual([a.d.now, a.d.next], ['', '']);
  a.sc.load(TL); a.sc.update(-0.01); assert.equal(a.d.now, '1-0', 'новый прогон снова считает по доле');
});
test('пунктир к следующей ноте — только в «Жду» при большом грифе и одиночных нотах', () => {
  const hops = (a) => a.main.calls.filter((c) => c === 'quadraticCurveTo').length;
  const a = make(); a.sc.load(TL); a.sc.wait(1); a.sc.update(3); assert.equal(hops(a), 0);
  a.sc.learn(true, { instant: true }); a.sc.update(3); assert.equal(hops(a), 1);
  a.sc.wait(null); a.sc.update(3); assert.equal(hops(a), 0);
  const C = [ev(0, ['1-0', '2-1']), ev(1, '1-1')];
  a.sc.load({ ...TL, events: C, fingers: ['i', 'i'] }); a.sc.wait(0); a.sc.update(0); assert.equal(hops(a), 0);
});
test('tag: «рано» видно у своей ноты и исчезает через 1,2 с', () => {
  const a = make(); a.sc.load(TL); a.sc.update(2); a.sc.tag(0, 'early'); a.tick(64);
  const t = a.main.texts.find((x) => x.t === 'рано'); assert.ok(t); assert.ok(Math.abs(t.x - a.sc.layout().nowX) < 2);
  a.tick(1300); assert.equal(a.texts().includes('рано'), false);
});
test('счёт: видны цифры как звучит голос, после счёта пусто; count: false — без цифр', () => {
  const a = make(), num = () => textOf(findAll(a.sc.el, (e) => /sc-count/.test(e.className))[0]);
  a.sc.load({ ...TL, countInBeats: 4, countLabels: ['1', '2', '1', '2'] });
  const got = []; for (const b of [-0.1, 0.1, 1.2, 2.3, 3.9, 4.1]) { a.sc.update(b); got.push(num()); }
  assert.deepEqual(got, ['', '1', '2', '1', '2', '']);
  a.sc.load({ ...TL, count: false }); a.sc.update(0.5); assert.equal(num(), '');
});
test('в покое кадров нет: эффекты догорели — raf больше не запрашивается', () => {
  const a = make(); a.sc.load(TL); a.sc.update(2); a.sc.mark(0, 'hit'); a.sc.mark(1, 'wrong', { heard: 60 }); a.sc.tag(0, 'ok');
  a.tick(1600); assert.equal(a.pending(), 0); const n = a.asked(); a.tick(1000); assert.equal(a.asked(), n);
});
test('learn: за 400 мс гриф дорастает; «уменьшить движение» — сразу; обратно тоже', () => {
  const a = make(); a.sc.load(TL); a.sc.learn(true); a.tick(200); const g = a.sc.layout().grow; assert.ok(g > 0.1 && g < 0.9, String(g));
  a.tick(260); assert.equal(a.sc.layout().grow, 1); a.sc.learn(false); a.tick(460); assert.equal(a.sc.layout().grow, 0);
  const b = make({ env: { calm: true } }); b.sc.load(TL); b.sc.learn(true); assert.equal(b.sc.layout().grow, 1);
});
test('resize: раскладка пересчитана, нота под линией стоит на линии, номер её лада виден', () => {
  const a = make({ showFingers: false }); a.sc.load(TL); a.sc.update(8); const x0 = a.sc.layout().nowX;
  a.size.width = 1024; a.size.height = 430; a.sc.resize();
  const L = a.sc.layout(); assert.notEqual(L.nowX, x0); assert.ok(L.lane.y + L.lane.h <= 430.01);
  assert.ok(a.main.texts.some((t) => t.t === '3' && Math.abs(t.x - L.nowX) < 2 && t.y > L.lane.y));
  assert.equal(a.log.layout >= 2, true);
});
test('нулевой размер (экран ещё не показан) — не падает и дорисовывает, когда размер появился', () => {
  const a = make(); a.size.width = 0; a.size.height = 0; a.sc.resize(); a.sc.load(TL); a.sc.update(1);
  a.size.width = 1280; a.size.height = 620; a.sc.resize(); assert.ok(a.texts().length > 10);
});
test('полоса тактов: такт с ошибкой помечен; подпись режима; «N подряд» видно с двух', () => {
  const a = make(), by = (c) => findAll(a.sc.el, (e) => String(e.className).split(' ').includes(c));
  a.sc.load(TL); assert.equal(by('sc-bar').length, 6);
  a.sc.mark(0, 'wrong'); a.sc.update(4.2); assert.equal(by('sc-bar')[0].dataset.bad, '1'); assert.equal(by('sc-bar')[1].dataset.bad, undefined);
  a.sc.phase('🐾 Жду тебя'); assert.equal(textOf(by('sc-phase')[0]), '🐾 Жду тебя');
  assert.equal(by('sc-run')[0].hidden, true); a.sc.mark(1, 'hit'); assert.equal(by('sc-run')[0].hidden, true); a.sc.mark(2, 'hit'); assert.equal(by('sc-run')[0].hidden, false);
});
test('fps-guard: 2 с по 30 мс → упростить; по 16 мс — нет; один долгий кадр и пауза — нет', () => {
  const run = (f) => { const g = createFpsGuard(); let r = false; for (let i = 0; i < 200; i++) r = g.feed(f(i)); return r; };
  assert.equal(run(() => 30), true); assert.equal(run(() => 16.7), false);
  assert.equal(run((i) => (i === 50 ? 300 : 16.7)), false); assert.equal(run((i) => (i === 50 ? 5000 : 16.7)), false);
  const g = createFpsGuard(); for (let i = 0; i < 100; i++) g.feed(30); assert.equal(g.feed(16), true, 'не мигает туда-сюда');
});
test('медленный планшет: свечение выключается, отметки остаются', () => {
  const a = make(); a.sc.load(TL); let b = 0; for (let i = 0; i < 100; i++) { a.tick(32); a.sc.update(b += 0.02); }
  assert.equal(a.d.lite, '1'); a.sc.mark(0, 'hit'); assert.equal(a.d.hits, '1');
});
test('«Жду»: дорожка едет рывками между нотами — это паузы ребёнка, а не медленный планшет', () => {
  const a = make(); a.sc.load(TL); a.sc.wait(0); let b = 0;
  for (let n = 0; n < 12; n++) { for (let i = 0; i < 17; i++) { a.tick(16); a.sc.update(b += 0.05); } a.tick(300); }
  assert.equal(a.d.lite, undefined);
});
test('отсвет догорает до конца и на быстрых экранах (120 и 144 Гц)', () => {
  for (const rate of [60, 90, 120, 144]) for (let k = 0; k < 40; k++) {
    const a = make(); a.sc.load(TL); a.sc.update(2); a.hz(1000, k % 17); a.sc.mark(0, 'wrong', { heard: 60 }); a.hz(rate, 2500);
    assert.equal(a.pending(), 0); assert.equal(a.main.calls.some((c) => c.startsWith('stop:rgb(255 77 87')), false, `${rate} Гц: красный луч остался`);
  }
});
test('пока песня идёт, один кадр — один рисунок, даже когда горят отметки', () => {
  const a = make(); a.sc.load(TL); let b = 2; a.sc.update(b); a.main.canvas.frames = 0; let n = 0;
  for (let i = 0; i < 60; i++) { if (i % 10 === 0) a.sc.mark(i / 10, 'miss'); a.tick(16); a.sc.update(b += 0.02); n++; }
  assert.ok(a.main.canvas.frames <= n + 2, `${a.main.canvas.frames} рисунков на ${n} кадров`);
});
test('низкая сцена: рисует без ошибок при любой высоте и возвращается к грифу', () => {
  const a = make(); a.sc.load(TL);
  for (const learn of [false, true]) { a.sc.learn(learn, { instant: true }); for (let h = 30; h <= 320; h += 10) { a.size.height = h; a.sc.resize(); a.sc.update(3); a.sc.mark(1, 'wrong', { heard: 60 }); a.tick(32); a.sc.mark(1, null); } }
  a.size.height = 620; a.sc.resize(); assert.ok(a.sc.layout().neck);
});
test('destroy: элемент убран, кадры остановлены, вызовы после — тихие', () => {
  const a = make(); a.sc.load(TL); a.sc.update(2); a.sc.mark(0, 'hit'); a.sc.destroy();
  assert.equal(a.host.children.length, 0); assert.equal(a.pending(), 0); a.sc.update(3); a.sc.mark(1, 'hit'); a.sc.learn(true); assert.equal(a.pending(), 0);
});

test('дорожка: у восьмых общая перекладина, приёмы подписаны, пауза нарисована; без них — ни одной новой надписи', () => {
  const a = make(); a.sc.load(TL); a.sc.update(2); const plain = a.texts(); assert.equal(plain.some((t) => ['H', 'P', '½', '1 тон'].includes(t)), false);
  const X = [ev(2, '2-1', 0.5), { ...ev(2.5, '2-3', 0.5), tech: 'h' }, { ...ev(3, '2-1', 1), tech: 'p' }, { ...ev(5, '1-3', 1), tech: 'b', semis: 1 }];
  const b = make(); b.sc.load({ ...TL, events: X, rests: [{ beat: 4, durBeats: 1 }], fingers: X.map(() => 'i'), totalBeats: 6 }); b.sc.update(2);
  for (const t of ['H', 'P', '½', 'ш']) assert.ok(b.texts().includes(t), t);
});
test('низкая дорожка: значки длительностей пропадают раньше слогов', () => {
  const strokes = (h) => { const a = make(); a.size.height = h; a.sc.resize(); a.sc.load(TL); a.sc.update(2); return { glyph: a.main.calls.includes('bezierCurveTo') || a.main.calls.filter((x) => x === 'ellipse').length > 0, syl: a.texts().some((t) => t.startsWith('та')) }; };
  assert.deepEqual(strokes(620), { glyph: true, syl: true }); assert.deepEqual(strokes(190), { glyph: false, syl: true });
});
test('большой гриф показывает, как сделать приём: подтяжка сдвигает струну, H и P — дуга между ладами', () => {
  const X = [{ ...ev(2, '1-3'), tech: 'b', semis: 2 }, ev(3, '2-1', 0.5), { ...ev(3.5, '2-3', 0.5), tech: 'h' }, ev(4, '1-0')], tl = { ...TL, events: X, totalBeats: 6, fingers: X.map(() => null) };
  const at = (beat, wait) => { const a = make(); a.sc.learn(true, { instant: true }); a.sc.load(tl); a.sc.update(beat); if (wait != null) a.sc.wait(wait); a.tick(64); return a; };
  const bend = at(2, 0), neckText = (a, s) => a.main.texts.filter((x) => x.t === s).length;
  assert.equal(neckText(bend, '1 тон'), 2, 'на дорожке и на грифе'); assert.ok(bend.main.calls.includes(`stroke:${SPACE.bent[0]}`), 'струна нарисована сдвинутой');
  const ham = at(3, 1); assert.equal(neckText(ham, 'H'), 2, 'молоточек виден заранее, пока ждём первую ноту'); assert.equal(ham.main.calls.includes(`stroke:${SPACE.bent[0]}`), false);
  const song = make(); song.sc.load(tl); song.sc.update(2); song.tick(64); assert.equal(neckText(song, '1 тон'), 1, 'в «Песне» гриф маленький: только дорожка');
});

test('сцена: ладовая метка рисуется с finger — цвет пальца и кольцо цвета ноты, открытая — без пальца', () => {
  const made = [], env = { makeCanvas: (w, h) => { const c = fakeCanvas(w, h); made.push(c); return { canvas: c.canvas, ctx: c.ctx }; } };
  const a = make({ env }); a.sc.load({ ...TL, events: [ev(2, '2-3'), ev(3, '1-0')], fingers: ['i', 'i'] }); a.sc.update(2); a.tick(64);
  const calls = made.flatMap((c) => c.calls), note = midiToName(sfToMidi('2-3')).color;
  assert.ok(calls.includes(`stop:${fingerStyle(3).color}`), 'камень — цвет пальца 3'); assert.ok(calls.includes(`stroke:${note}`), 'кольцо — цвет ноты');
});
