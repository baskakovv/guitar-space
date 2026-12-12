// Горячие клавиши в связке: плеер уроков (педаль проходит шаги), итог песни, Escape в альбоме.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeProgress } from '../app/js/store/app-progress.js';

const listeners = {};
const made = [];
class FakeEl {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.listeners = {}; this.style = { removeProperty() {}, setProperty() {} }; this.dataset = {}; this.children = []; this.hidden = false; this.textContent = ''; this.className = '';
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; made.push(this); }
  setAttribute(k, v) { this.attrs[k] = v; if (k === 'hidden') this.hidden = true; if (k === 'disabled') this.disabled = true; }
  addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }
  append(...k) { this.children.push(...k); }
  replaceChildren(...k) { this.children = k; }
  remove() {}
  click() { if (!this.disabled) (this.listeners.click ?? []).forEach((f) => f({ target: this })); this.onclick?.(); }
  querySelector() { return new FakeEl('x'); }
  getBoundingClientRect() { return {}; }
}
globalThis.document = { createElement: (t) => new FakeEl(t), createElementNS: (n, t) => new FakeEl(t), body: new FakeEl('body'),
  addEventListener: (t, f) => { (listeners[t] ??= []).push(f); }, removeEventListener() {} };
const { playLesson } = await import('../app/js/ui/lesson-player.js');
const { hotkeys } = await import('../app/js/ui/hotkeys.js');
hotkeys.install();

const key = (code, extra = {}) => { const ev = { code, key: code, target: { tagName: 'BODY' }, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra }; listeners.keydown.forEach((f) => f(ev)); return ev; };
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
function storage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; }
const makeApp = () => ({
  progress: makeProgress(storage()), silent: true, dev: false, today: () => '2026-12-12',
  content: { lesson: async () => null, common: { idle: [{ id: 'C-x-1', text: 'a' }], levelUp: [{ id: 'C-x-2', text: 'l' }], planetDone: [{ id: 'C-x-3', text: 'p' }], stepFailed: { id: 'C-x-4', text: 'f' } },
    planets: { planets: [{ id: 'pl', lessons: ['X1', 'X9'] }] } },
  voice: { stop() {} }, akkordiy: { pose() {}, say: async () => {}, clear() {} },
});
const lesson = (n) => ({ id: 'X1', planet: 'pl', title: 't', kind: 'new', steps: Array.from({ length: n }, () => ({ type: 'say', block: 'ritual' })) });
const nextBtn = () => made.find((e) => String(e.className).includes('lp-next'));

test('плеер: Enter при скрытом «Дальше» ничего не делает; после setNext клавиша жмёт «Дальше» (после 350 мс); отмена снимает привязки', async () => {
  made.length = 0;
  const app = makeApp(); const app2 = { ...app, content: { ...app.content, lesson: async () => lesson(2) } };
  app2.content.lesson = async () => lesson(2);
  const seen = [];
  const loadStep = () => ({ run: async (stage, step, a, ui) => { seen.push('start'); await ui.setNext(); seen.push('next'); return { score: 1 }; } });
  const p = playLesson('X1', { el: new FakeEl('div'), loadStep }, app2);
  await tick(30);
  assert.equal(nextBtn().hidden, false, 'шаг вызвал setNext');
  key('Enter'); // сразу после появления: глотаем
  await tick(30);
  assert.deepEqual(seen, ['start'], 'первые 350 мс нажатие не засчитано');
  await tick(400);
  const ev = key('PageDown'); // педаль: вперёд
  assert.equal(ev.defaultPrevented, true);
  await tick(30);
  assert.deepEqual(seen.slice(0, 3), ['start', 'next', 'start'], 'второй шаг начался, перескока нет');
  await tick(400);
  key('Space'); key('Enter', {}); // два нажатия подряд: один шаг
  await tick(30);
  const res = await Promise.race([p, tick(300).then(() => 'pending')]);
  assert.notEqual(res, 'pending', 'после второго «Дальше» урок завершился');
  assert.equal(hotkeys.resolve('next'), null, 'после конца привязок нет');
  assert.equal(hotkeys.resolve('again'), null);
});

test('плеер: пока «Дальше» скрыто, Space/PageDown/Enter ничего не нажимают', async () => {
  made.length = 0;
  const app = makeApp(); app.content.lesson = async () => lesson(1);
  let release; const gate = new Promise((r) => { release = r; });
  const p = playLesson('X1', { el: new FakeEl('div'), loadStep: () => ({ run: async () => { await gate; return { score: 1 }; } }) }, app);
  await tick(30);
  assert.equal(nextBtn().hidden, true);
  for (const c of ['Enter', 'Space', 'PageDown']) assert.equal(key(c).defaultPrevented, false, c);
  release(); await Promise.race([p, tick(300)]);
});

test('итог песни: слой кнопок карточки сверху — PageDown/Enter = «Дальше», PageUp/R = «Ещё раз», Play под ним молчит; после закрытия слой снят', () => {
  const mk = (name) => { const b = { name, clicks: 0, hidden: false, disabled: false, dataset: {}, parentElement: null, click() { this.clicks++; } }; return b; };
  const go = mk('go'), again0 = mk('lessonAgain');
  const off1 = hotkeys.bind({ main: go, again: again0 });
  go.hidden = true; // итог открыт: «Играть» скрыта
  const fwd = mk('Дальше'), again = mk('Ещё раз');
  const off2 = hotkeys.bind({ again, main: fwd, next: fwd });
  const t0 = Date.now();
  const wait = (ms) => { while (Date.now() - t0 < 0 || Date.now() < t0 + ms) { /* sync wait */ } };
  key('PageDown'); assert.deepEqual([fwd.clicks, go.clicks], [1, 0]);
  wait(300); key('PageUp'); assert.deepEqual([again.clicks, again0.clicks], [1, 0]);
  off2(); go.hidden = false;
  wait(300); key('Space'); assert.equal(go.clicks, 1, 'после закрытия итога Space снова жмёт «Играть»');
  off1();
});

test('альбом: Escape закрывает окно «Удалить?», урок/экран не трогает', async () => {
  const { albumScreen, unmountAlbum } = await import('../app/js/ui/album.js');
  const { fakeDom, findAll } = await import('./fixtures/fake-dom.mjs');
  const dom = fakeDom();
  const L = Object.fromEntries(['start', 'empty', 'playfail', 'broken', 'deleted', 'dlfail', 'delfail'].map((k) => [k, { id: k, text: k }]));
  const app = { silent: true, audio: {}, content: { common: { album: L } }, akkordiy: { pose() {}, say() {} },
    album: { list: async () => [{ id: 1, title: 'A', lessonId: 'K3', dateISO: '2026-12-12', seconds: 5 }], get: async () => new Blob(['a']), remove: async () => {} } };
  const el = dom('div');
  albumScreen(el, {}, app);
  await tick(50);
  const del = findAll(el, (e) => e.attrs?.['aria-label'] === 'Удалить запись')[0];
  assert.ok(del, 'кнопка удаления есть');
  del.click();
  assert.equal(findAll(el, (e) => String(e.className).includes('al-modal')).length, 1);
  // Escape через общий экземпляр: он слушает document, созданный до fakeDom, поэтому вызываем зарегистрированный слушатель напрямую
  listeners.keydown.forEach((f) => f({ code: 'Escape', key: 'Escape', target: { tagName: 'BODY' }, defaultPrevented: false, preventDefault() {} }));
  assert.equal(findAll(el, (e) => String(e.className).includes('al-modal')).length, 0, 'окно закрыто');
  unmountAlbum();
});
