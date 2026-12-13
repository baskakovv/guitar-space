// «Нажми — объясню»: explain у шагов howTo, поиск терминов в тексте, голосовые строки, настройка explainTaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTermMatcher, splitTerms, termLine, stepLine, fingerTerm, termRegExp } from '../app/js/core/terms.js';
import { createPlayLogic } from '../app/js/steps/play-logic.js';
import { holdMute, releaseMute, muteFor } from '../app/js/steps/mic-util.js';
import { createRoundGate } from '../app/js/steps/pulse-logic.js';
import { explain, closeExplain } from '../app/js/ui/explain.js';
import { createAkkordiy, bubbleHoldMs } from '../app/js/ui/akkordiy.js';
import { emptyState, parse } from '../app/js/store/progress.js';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const common = read('app/content/common.json');
const terms = read('app/content/terms.json');

test('у каждого шага howTo есть explain: буквальный, ≤140 символов, без эмодзи, с названием руки у p', () => {
  for (const g of ['p', 'fingers']) {
    assert.equal(common.howTo[g].length, 3);
    for (const s of common.howTo[g]) {
      assert.ok(typeof s.explain === 'string' && s.explain.length > 20, `${s.id}: explain`);
      assert.ok(s.explain.length <= 140, `${s.id}: ${s.explain.length}`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(s.explain), `${s.id}: эмодзи`);
      assert.ok(!/кочк/i.test(s.explain), `${s.id}: кочка`);
      assert.ok(/правой руки|правая рука/i.test(s.explain), `${s.id}: назвать руку`);
    }
  }
  assert.equal(common.howTo.fingers[1].explain, 'Кончик пальца правой руки цепляет струну и тянет её к ладони. Потом отпускает.');
});
test('quiz finger-is-p: большой палец правой руки, лягушка только картинка', () => {
  const l = common.quiz.finger.is.p;
  assert.equal(l.text, 'Это большой палец правой руки, наша лягушка, буква p.');
  assert.equal(l.tts, 'Это большой палец правой руки, наша лягушка, буква пэ.');
});

test('splitTerms: находит словоформы, регистр и ё/е не важны, длинные формы раньше коротких', () => {
  const m = buildTermMatcher([
    { id: 'grif', forms: ['гриф', 'грифа'] },
    { id: 'lad', forms: ['лад', 'лада', 'ладу'] },
    { id: 'otkr', forms: ['открытая струна', 'открытой струны'] },
    { id: 'struna', forms: ['струна', 'струны', 'струну'] },
  ]);
  const seg = splitTerms('Пальцы бегают по Грифу? Нет: по грифа ладу.', m);
  assert.deepEqual(seg.map(s => s.text).join(''), 'Пальцы бегают по Грифу? Нет: по грифа ладу.');
  assert.deepEqual(seg.filter(s => s.term).map(s => [s.text, s.term.id]), [['грифа', 'grif'], ['ладу', 'lad']]);
  const s2 = splitTerms('Сыграй открытую струну.', m);
  assert.deepEqual(s2.filter(s => s.term).map(s => s.term.id), ['struna']); // «открытую» — другая форма, «струну» — термин
  const s3 = splitTerms('Это открытая струна и ещё струны.', m);
  assert.deepEqual(s3.filter(s => s.term).map(s => [s.text, s.term.id]), [['открытая струна', 'otkr'], ['струны', 'struna']]);
  assert.deepEqual(splitTerms('гриффон лады', m).filter(s => s.term), []); // не часть другого слова
  assert.deepEqual(splitTerms('Ёлка', m), [{ text: 'Ёлка' }]);
  assert.deepEqual(splitTerms('', m), []);
});
test('splitTerms на настоящем словарике: каждая форма находится, у основы с * — реальное склонённое слово', () => {
  const m = buildTermMatcher(terms);
  const STEM = { 'верх*': 'верхний', 'нижн*': 'нижний' }; // основа «слово*» = любое слово, начинающееся с неё
  const stems = terms.flatMap(t => t.forms).filter(f => f.endsWith('*'));
  assert.deepEqual(stems.filter(f => !STEM[f]), [], 'для каждой основы с * нужен пример в STEM');
  for (const t of terms) for (const f of t.forms) {
    const word = f.endsWith('*') ? STEM[f] : f;
    const seg = splitTerms(`Тут ${word} есть.`, m);
    assert.ok(seg.some(s => s.term?.id === t.id), `${t.id}: форма «${word}» не найдена`);
  }
  assert.ok(!terms.flatMap(t => t.forms).some(f => f.includes('*') && !f.endsWith('*')));
  assert.ok(termRegExp(['верх*']).test('Верхний лад'));
  assert.ok(!termRegExp(['верх*']).test('Переверх'));
});
test('splitTerms: подчёркивается только первое вхождение каждого термина в реплике', () => {
  const m = buildTermMatcher([{ id: 'struna', forms: ['струна', 'струну'] }, { id: 'lad', forms: ['лад'] }]);
  const seg = splitTerms('Струна, лад и снова струну.', m);
  assert.deepEqual(seg.filter(s => s.term).map(s => s.text), ['Струна', 'лад']);
  assert.equal(seg.map(s => s.text).join(''), 'Струна, лад и снова струну.');
  assert.equal(splitTerms('Струна, струну.', m, { once: false }).filter(s => s.term).length, 2);
});

test('голосовые строки: терм T-<id> (tts если есть), шаг howTo <id>-explain, палец — готовая «is»-строка', () => {
  const t = { id: 'grif', explain: 'Гриф — ручка.', tts: 'Гриф ручка.' };
  assert.deepEqual(termLine(t), { id: 'T-grif', text: 'Гриф — ручка.', tts: 'Гриф ручка.' });
  assert.deepEqual(termLine({ id: 'lad', explain: 'Лад.' }), { id: 'T-lad', text: 'Лад.' });
  assert.deepEqual(stepLine({ id: 'C-howTo-p-2', explain: 'Толкни.' }), { id: 'C-howTo-p-2-explain', text: 'Толкни.' });
  const f = fingerTerm(common, 'p');
  assert.equal(f.line.id, 'C-quiz-finger-is-p');
  assert.ok(f.short.length <= 40 && f.short.includes('Большой'));
  assert.equal(f.show.kind, 'hand');
  assert.equal(fingerTerm(common, 2).show.hand, 'left');
});

test('settings.explainTaps: по умолчанию true, булево сохраняется, мусор → true', () => {
  assert.equal(emptyState().settings.explainTaps, true);
  const mk = v => parse(JSON.stringify({ ...emptyState(), settings: { explainTaps: v } })).settings.explainTaps;
  assert.equal(mk(false), false);
  assert.equal(mk(true), true);
  assert.equal(mk('нет'), true);
});

// ---------- пауза шага на время объяснения ----------
test('play-logic: пока открыта карточка — ни подсказки о бездействии, ни засчитывания; после — сброс', () => {
  const lg = createPlayLogic({ targets: [1, 2], count: 1, idleMs: 1000, startMs: 0 });
  lg.pause();
  assert.equal(lg.tick(50000), null, 'нет idle на паузе');
  assert.equal(lg.feed({ string: 1, tMs: 100 }).kind, 'ignored', 'нет засчитывания на паузе');
  assert.equal(lg.done(), 0); assert.equal(lg.expected(), 1);
  lg.resume(60000);
  assert.equal(lg.tick(60500), null, 'отсчёт бездействия начат заново');
  assert.equal(lg.tick(61500), 'idle');
  assert.equal(lg.feed({ string: 1, tMs: 61600 }).kind, 'hit');
});
test('mic-util: holdMute держит микрофон глухим, releaseMute размыкает после хвоста', async () => {
  const app = { mic: { muted: false, mute() { this.muted = true; }, unmute() { this.muted = false; } } };
  holdMute(app);
  assert.equal(app.mic.muted, true);
  await new Promise(r => setTimeout(r, 30));
  assert.equal(app.mic.muted, true);
  releaseMute(app, 40);
  assert.equal(app.mic.muted, true, 'хвост голоса ещё идёт');
  await new Promise(r => setTimeout(r, 90));
  assert.equal(app.mic.muted, false);
});

test('mic-util: releaseMute не размыкает раньше конца глушения, начатого до объяснения', async () => {
  const app = { mic: { muted: false, mute() { this.muted = true; }, unmute() { this.muted = false; } } };
  muteFor(app, 250); // звук образца ещё идёт
  holdMute(app);
  releaseMute(app, 40);
  await new Promise(r => setTimeout(r, 120));
  assert.equal(app.mic.muted, true, 'образец ещё звучит');
  await new Promise(r => setTimeout(r, 200));
  assert.equal(app.mic.muted, false);
});

test('pulse-logic: пауза обрывает круг, резюме даёт новый круг, попытка не тратится', async () => {
  const g = createRoundGate();
  const a = g.begin();
  assert.equal(g.alive(a), true);
  g.pause();
  assert.equal(g.alive(a), false);
  let woke = false;
  const w = g.whenResumed().then(() => { woke = true; });
  await Promise.resolve();
  assert.equal(woke, false);
  g.resume(); await w;
  const b = g.begin();
  assert.equal(g.alive(b), true); assert.equal(g.alive(a), false);
  assert.equal(g.pauses(), 1);
  assert.equal(g.alive(g.begin()), true);
  await g.whenResumed(); // без паузы не ждёт
});

// ---------- подделка DOM ----------
function fakeDom() {
  const docL = {};
  const mk = tag => {
    const cl = new Set();
    const e = { tag, tagName: String(tag).toUpperCase(), children: [], dataset: {}, attrs: {}, listeners: {}, className: '', textContent: '', parent: null, style: { setProperty() {} },
      classList: { add: c => cl.add(c), remove: c => cl.delete(c), toggle: (c, on) => (on ? cl.add(c) : cl.delete(c)), has: c => cl.has(c) },
      append(...k) { for (const x of k) { if (typeof x === 'object') x.parent = e; e.children.push(x); } },
      replaceChildren(...k) { e.children = []; e.append(...k); },
      remove() { if (e.parent) e.parent.children = e.parent.children.filter(c => c !== e); e.parent = null; removed.push(e); },
      setAttribute(k, v) { e.attrs[k] = v; }, getAttribute: k => e.attrs[k],
      addEventListener(t, f) { (e.listeners[t] ??= []).push(f); },
      focus() { globalThis.document.activeElement = e; }, querySelector: () => null };
    Object.defineProperty(e, 'onclick', { set(f) { (e.listeners.click ??= []).push(f); } });
    return e;
  };
  const removed = [];
  const body = mk('body');
  globalThis.document = { createElement: mk, createTextNode: text => ({ text, textContent: text }), body, activeElement: null,
    addEventListener(t, f) { (docL[t] ??= []).push(f); }, removeEventListener(t, f) { docL[t] = (docL[t] ?? []).filter(x => x !== f); } };
  return { mk, body, docL, removed, click: e => (e.listeners.click ?? []).forEach(f => f({ target: e, stopPropagation() {} })) };
}
const find = (e, cls) => { if (e.className?.split?.(' ').includes(cls)) return e; for (const c of e.children ?? []) { const r = typeof c === 'object' && find(c, cls); if (r) return r; } return null; };

test('explain.js: открытие глушит микрофон, ставит шаг на паузу, останавливает речь и озвучивает; фон не закрывает; «Понятно» и Esc закрывают', async () => {
  const dom = fakeDom();
  const log = [];
  const app = { mic: { muted: false, mute() { this.muted = true; log.push('mute'); }, unmute() { this.muted = false; } },
    voice: { stop: () => log.push('stop'), say: l => { log.push(`say:${l.id}`); return Promise.resolve(); } },
    akkordiy: { pose() {}, clear: () => log.push('clear') },
    explainHooks: { pause: () => log.push('pause'), resume: () => log.push('resume') } };
  const trigger = dom.mk('button'); globalThis.document.activeElement = trigger;
  const done = explain({ id: 'grif', short: 'Гриф', explain: 'Гриф — ручка.' }, { app });
  assert.equal(app.explainPaused, true);
  assert.equal(app.mic.muted, true);
  assert.deepEqual(log.slice(0, 4), ['mute', 'pause', 'stop', 'say:T-grif']);
  const back = dom.body.children.at(-1);
  assert.equal(find(back, 'xp-card').attrs['aria-modal'], 'true');
  dom.click(back); // тап по фону — не закрывает
  assert.equal(app.explainPaused, true);
  assert.ok(dom.body.children.includes(back));
  dom.docL.keydown.forEach(f => f({ key: 'Escape' }));
  await done;
  assert.equal(app.explainPaused, false);
  assert.ok(!dom.body.children.includes(back));
  assert.equal(log.at(-1), 'resume');
  assert.equal(globalThis.document.activeElement, trigger, 'фокус вернулся на то, что нажали');
  assert.equal(app.mic.muted, true, 'хвост голоса ещё глушится');
  // повторное объяснение закрывает прежнее и снова говорит
  const d2 = explain({ id: 'lad', short: 'Лад', explain: 'Лад.' }, { app });
  dom.click(find(dom.body.children.at(-1), 'xp-ok'));
  await d2;
  // слово-термин (span role=button): фокус ему не возвращаем — иначе Enter снова откроет объяснение вместо «Дальше»
  const term = dom.mk('span'); globalThis.document.activeElement = term;
  const d3 = explain({ id: 'grif', short: 'Гриф', explain: 'Гриф — ручка.' }, { app });
  globalThis.document.activeElement = null;
  dom.click(find(dom.body.children.at(-1), 'xp-ok'));
  await d3;
  assert.notEqual(globalThis.document.activeElement, term, 'фокус не вернулся на слово-термин');
  assert.equal(app.explainPaused, false);
  closeExplain(); delete globalThis.document;
});

test('akkordiy: в реплике подчёркнуто только первое вхождение термина, спан нажимается', async () => {
  const dom = fakeDom();
  globalThis.Image = class {};
  const el = dom.mk('div');
  const asked = [];
  const matcher = buildTermMatcher([{ id: 'struna', forms: ['струна', 'струну'] }]);
  const akk = createAkkordiy(el, { say: () => Promise.resolve() }, { matcher, onTerm: t => asked.push(t.id), termsOn: () => true });
  const p = akk.say({ id: 'x', text: 'Тронь струну. Ещё струну.' });
  const text = find(el, 'bubble-text');
  const spans = text.children.filter(c => c.className?.includes('term'));
  assert.equal(spans.length, 1);
  assert.equal(spans[0].textContent, 'струну');
  assert.equal(spans[0].attrs.role, 'button');
  dom.click(spans[0]);
  assert.deepEqual(asked, ['struna']);
  akk.clear(); await p; delete globalThis.document;
});

test('akkordiy: облачко не мешает кнопкам — любое касание экрана его прячет, касание подчёркнутого слова — нет', async () => {
  const dom = fakeDom();
  globalThis.Image = class {};
  const el = dom.mk('div');
  const matcher = buildTermMatcher([{ id: 'struna', forms: ['струну'] }]);
  const akk = createAkkordiy(el, { say: () => new Promise(() => {}) }, { matcher, onTerm: () => {}, termsOn: () => true });
  akk.say({ id: 'x', text: 'Тронь струну.' });
  const bubble = find(el, 'bubble');
  assert.equal(bubble.hidden, false);
  const term = find(el, 'bubble-text').children.find(c => c.className?.includes('term'));
  dom.docL.pointerdown.forEach(f => f({ target: { closest: (sel) => (sel === '.term' ? term : null) } }));
  assert.equal(bubble.hidden, false, 'нажали подчёркнутое слово — облачко остаётся (откроется объяснение)');
  dom.docL.pointerdown.forEach(f => f({ target: { closest: () => null } }));
  assert.equal(bubble.hidden, true, 'нажали кнопку (даже пока кот говорит) — облачко убралось');
  dom.docL.pointerdown.forEach(f => f({ target: {} })); // текстовый узел без closest — не падаем
  delete globalThis.document;
});

test('akkordiy: после голоса облачко держится недолго — текст уже прочитан вслух и есть в карточке шага', () => {
  assert.equal(bubbleHoldMs({ wide: true }), 1200);
  assert.equal(bubbleHoldMs({ wide: true, terms: true }), 2500, 'подчёркнутое слово ещё можно успеть нажать');
  assert.equal(bubbleHoldMs({}), 3000);
  assert.equal(bubbleHoldMs({ terms: true }), 4000);
});

test('explain.js: Enter закрывает карточку («Понятно» с клавиатуры или педали), а глобальные клавиши под ней молчат', async () => {
  const dom = fakeDom();
  const app = { mic: { mute() {}, unmute() {} }, voice: { stop() {}, say: () => Promise.resolve() }, akkordiy: { pose() {}, clear() {} }, explainHooks: { pause() {}, resume() {} } };
  const { isExplainOpen } = await import('../app/js/ui/explain.js');
  const done = explain({ id: 'grif', short: 'Гриф', explain: 'Гриф — ручка.' }, { app });
  assert.equal(isExplainOpen(), true);
  let prevented = false;
  dom.docL.keydown.forEach((f) => f({ key: 'Enter', code: 'Enter', preventDefault() { prevented = true; } }));
  await done;
  assert.equal(isExplainOpen(), false);
  assert.equal(prevented, true);
});
