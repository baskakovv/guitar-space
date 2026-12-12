// Шаг record: путь записи с подделками MediaRecorder / ui / альбома (без браузера).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, textOf, byLabel, findAll } from './fixtures/fake-dom.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, ms = 3000) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('until: не дождались'); await sleep(10); } };

class FakeRecorder {
  static made = [];
  static isTypeSupported = () => true;
  constructor(stream, opts) { this.stream = stream; this.opts = opts; this.state = 'inactive'; this.mimeType = 'audio/webm'; this.stops = 0; FakeRecorder.made.push(this); }
  start() { this.state = 'recording'; setTimeout(() => this.ondataavailable?.({ data: new Blob(['abc']) }), 5); }
  stop() { this.stops++; if (this.state === 'inactive') return; this.state = 'inactive'; setTimeout(() => this.onstop?.(), 1); }
  pause() { if (this.throwOnPause) throw new Error('pause'); this.state = 'paused'; }
  resume() { this.state = 'recording'; }
}
class FakeAudio { constructor() { this.paused = true; this.currentTime = 0; } play() { this.paused = false; this.onplay?.(); return Promise.resolve(); } pause() { this.paused = true; this.onpause?.(); } }

const L = {
  nomic: { id: 'C-record-nomic', text: 'Запись не получится: микрофон выключен. Ничего, идём дальше.' },
  start: { id: 'C-record-start', text: 'Нажми красную кнопку. Тогда я замолчу и буду слушать.' },
  review: { id: 'r', text: 'Готово!' }, saved: { id: 's', text: 'Записано' }, again: { id: 'a', text: 'Ещё разок' },
  quota: { id: 'q', text: 'Мало места' }, fail: { id: 'f', text: 'Помешало' },
};

async function harness({ seconds = 1, stream = {}, addImpl, stopWatchdogMs } = {}) {
  const dom = fakeDom();
  globalThis.MediaRecorder = FakeRecorder; globalThis.Audio = FakeAudio; FakeRecorder.made = [];
  const said = [], adds = [];
  let cancelFns = [], hooks = null, nextResolve = null, nextCalls = 0;
  const app = {
    content: { common: { record: L } }, mic: { stream, state: 'ok', muted: false, mute() { this.muted = true; }, unmute() { this.muted = false; } }, audio: {}, silent: true, dev: false,
    today: () => '2026-12-12', akkordiy: { clear() {}, pose() {} }, voice: { stop() {} },
    album: { add: async (m) => { adds.push(m); if (addImpl) return addImpl(m); return 1; } },
  };
  const ui = {
    pose() {}, layout() {}, showDadTip() {}, alive: () => !cancelled(), onCancel: (f) => cancelFns.push(f), onExplain: (h) => { hooks = h; },
    later: (ms, fn) => setTimeout(() => { if (!cancelled()) fn(); }, 1), lesson: { id: 'K3' },
    say: async (l) => { said.push(l.id ?? l); }, setNext: () => { nextCalls++; return new Promise((r) => { nextResolve = r; }); },
  };
  let dead = false; const cancelled = () => dead;
  const stage = dom('div');
  const { run } = await import('../app/js/steps/record.js');
  const result = run(stage, { type: 'record', title: 'До', seconds, ...(stopWatchdogMs ? { stopWatchdogMs } : {}), prompt: { id: 'p', text: 'Играй' } }, app, ui);
  return {
    app, ui, stage, said, adds, result, FakeRecorder,
    hooks: () => hooks, next: () => nextResolve, nextCalls: () => nextCalls,
    cancel: () => { dead = true; cancelFns.forEach((f) => f()); },
    btn: (label) => byLabel(stage, label),
    has: (label) => Boolean(byLabel(stage, label)),
    text: () => textOf(stage),
  };
}

test('record: без микрофона — карточка из common.json и «Дальше», score null', async () => {
  const t = await harness({ stream: null });
  await until(() => t.next());
  assert.match(t.text(), /Запись не получится: микрофон выключен/);
  assert.equal(t.has('⏺'), false);
  t.next()();
  assert.deepEqual(await t.result, { score: null });
});

test('record: полный путь — кнопка ждёт, пока говорит подсказка, отсчёт, автостоп, прослушать, сохранить, «Записано»', async () => {
  const t = await harness({ seconds: 1 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  assert.match(t.text(), /Запись: 1 секунда/);
  assert.ok(t.has('Пропустить'));
  t.btn('⏺ Запись').click();
  await until(() => t.has('⏹ Стоп'));
  assert.equal(t.FakeRecorder.made.length, 1);
  await until(() => t.has('Сохранить в альбом'), 4000); // автостоп через seconds
  assert.ok(t.said.includes('r'));
  t.btn('Сохранить в альбом').click();
  await until(() => t.next());
  assert.equal(t.adds.length, 1);
  assert.deepEqual([t.adds[0].title, t.adds[0].lessonId, t.adds[0].dateISO], ['До', 'K3', '2026-12-12']);
  assert.ok(t.adds[0].blob instanceof Blob);
  assert.ok(t.said.includes('s'), 'после сохранения звучит «Записано»');
  t.next()();
  assert.deepEqual(await t.result, { score: null });
});

test('record: слишком короткая запись — назад к кнопке, ничего не сохранено', async () => {
  const t = await harness({ seconds: 5 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('⏹ Стоп'));
  t.btn('⏹ Стоп').click();
  await until(() => t.has('⏺ Запись'));
  assert.equal(t.adds.length, 0);
});

test('record: «Не надо» отменяет отсчёт — рекордер не создаётся', async () => {
  const t = await harness({ seconds: 5 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('Не надо'));
  t.btn('Не надо').click();
  await until(() => t.has('⏺ Запись'));
  await sleep(50);
  assert.equal(t.FakeRecorder.made.length, 0);
});

test('record: отмена шага во время записи — рекордер остановлен, ничего не показывается и не сохраняется', async () => {
  const t = await harness({ seconds: 5 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('⏹ Стоп'));
  const rec = t.FakeRecorder.made[0];
  t.cancel();
  assert.equal(rec.state, 'inactive');
  await sleep(40);
  assert.equal(t.has('Сохранить в альбом'), false);
  assert.equal(t.adds.length, 0);
});

test('record: ошибка рекордера — запись сброшена (review не вызывается), есть «Ещё раз» и «Пропустить»; пропуск не требует сохранения и молчит о «Записано»', async () => {
  const t = await harness({ seconds: 5 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('⏹ Стоп'));
  const rec = t.FakeRecorder.made[0];
  rec.onerror();
  await sleep(30);
  assert.ok(t.has('Ещё раз') && t.has('Пропустить'));
  assert.equal(t.has('Сохранить в альбом'), false, 'после ошибки review не открывается');
  assert.equal(rec.state, 'inactive');
  t.btn('Пропустить').click();
  assert.deepEqual(await t.result, { score: null });
  assert.equal(t.said.includes('s'), false);
  assert.equal(t.nextCalls(), 0);
});

test('record: квота при сохранении — кнопка «Сохранить» (не «Ещё раз»), «Скачать», «Пропустить»; пропуск идёт дальше без «Записано»', async () => {
  const t = await harness({ seconds: 1, addImpl: async () => { throw Object.assign(new Error('full'), { quota: true }); } });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('Сохранить в альбом'), 4000);
  t.btn('Сохранить в альбом').click();
  await until(() => t.has('⬇ Скачать'));
  assert.ok(t.has('Сохранить') && t.has('Пропустить'));
  assert.equal(t.has('Ещё раз'), false);
  assert.ok(t.said.includes('q'));
  t.btn('Пропустить').click();
  assert.deepEqual(await t.result, { score: null });
  assert.equal(t.said.includes('s'), false);
});

test('record: карточка объяснения ставит запись на паузу; возобновление с задержкой ~300 мс; сбой хука не ломает шаг', async () => {
  const t = await harness({ seconds: 5 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('⏹ Стоп'));
  const rec = t.FakeRecorder.made[0];
  t.hooks().pause();
  assert.equal(rec.state, 'paused');
  t.hooks().resume();
  assert.equal(rec.state, 'paused', 'хвост голоса объяснения не пишем');
  await sleep(380);
  assert.equal(rec.state, 'recording');
  rec.throwOnPause = true;
  assert.doesNotThrow(() => t.hooks().pause());
  t.cancel();
});

// ---------- микрофон не остаётся глухим после прослушивания ----------
async function reviewPlaying(opts = {}) {
  const t = await harness({ seconds: 1, ...opts });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('Сохранить в альбом'), 4000);
  t.btn('▶ Послушать').click();
  await until(() => t.app.mic.muted === true);
  return t;
}
const unmutedAfterTail = async (t) => { await sleep(750); assert.equal(t.app.mic.muted, false, 'микрофон снова слышит'); };

test('record: «Пропустить» во время прослушивания — микрофон размыкается после хвоста', async () => {
  const t = await reviewPlaying();
  t.btn('Пропустить').click();
  assert.deepEqual(await t.result, { score: null });
  await unmutedAfterTail(t);
});
test('record: «Ещё раз» во время прослушивания — микрофон размыкается', async () => {
  const t = await reviewPlaying();
  t.btn('Ещё раз').click();
  await until(() => t.has('⏺ Запись'));
  await unmutedAfterTail(t);
  t.cancel();
});
test('record: «Сохранить» во время прослушивания — микрофон размыкается', async () => {
  const t = await reviewPlaying();
  t.btn('Сохранить в альбом').click();
  await until(() => t.next());
  await unmutedAfterTail(t);
  t.next()();
});
test('record: отмена шага во время прослушивания — микрофон размыкается (и повторная отмена безвредна)', async () => {
  const t = await reviewPlaying();
  t.cancel();
  t.cancel();
  await unmutedAfterTail(t);
});
test('record: пауза и конец прослушивания тоже размыкают микрофон', async () => {
  const t = await reviewPlaying();
  t.btn('⏸ Пауза').click();
  await unmutedAfterTail(t);
  t.cancel();
});

test('record: двойной тап «Сохранить в альбом» сохраняет один раз', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const t = await harness({ seconds: 1, addImpl: async () => { await gate; return 1; } });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('Сохранить в альбом'), 4000);
  const b = t.btn('Сохранить в альбом');
  b.click(); b.click();
  assert.equal(t.has('Сохранить в альбом'), false, 'кнопки убраны, пока идёт сохранение');
  release();
  await until(() => t.next());
  assert.equal(t.adds.length, 1);
  t.next()();
});

test('record: M4 — onstop не пришёл: через ~3 с сторожок открывает прослушивание, повторно не открывает', async () => {
  const t = await harness({ seconds: 5, stopWatchdogMs: 150 });
  await until(() => t.has('⏺ Запись') && !t.btn('⏺ Запись').disabled);
  t.btn('⏺ Запись').click();
  await until(() => t.has('⏹ Стоп'));
  await sleep(2300); // минимальная длина записи (2 с)
  const rec = t.FakeRecorder.made[0];
  rec.stop = function () { this.stops++; this.state = 'inactive'; }; // как на Android: onstop молчит
  t.btn('⏹ Стоп').click();
  assert.equal(t.has('Сохранить в альбом'), false, 'сразу прослушивания нет');
  await until(() => t.has('Сохранить в альбом'), 2000);
  rec.onstop?.(); // запоздалый onstop не должен ничего сломать
  await sleep(30);
  assert.ok(t.has('Сохранить в альбом'));
  t.cancel();
});
