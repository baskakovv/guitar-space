// Горячие клавиши: карта по event.code, disabled/hidden, поля ввода, Escape, снятие привязок, окно клавиш, подсказки.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, findAll, textOf } from './fixtures/fake-dom.mjs';
import { createHotkeys, actionFor, KEYMAP, hintVisible, isLive, HELP_ROWS } from '../app/js/ui/hotkeys.js';

function setup({ explainOpen = false, hover = false } = {}) {
  fakeDom();
  const doc = globalThis.document;
  const listeners = {};
  doc.addEventListener = (t, f) => { (listeners[t] ??= []).push(f); };
  doc.removeEventListener = (t, f) => { listeners[t] = (listeners[t] ?? []).filter((x) => x !== f); };
  doc.body.classList.has = doc.body.classList.has;
  let open = explainOpen;
  const clock = { t: 1000 };
  const hk = createHotkeys({ now: () => clock.t, doc, win: { matchMedia: () => ({ matches: hover }), getComputedStyle: () => ({ position: 'relative' }) }, isExplainOpen: () => open });
  hk.install();
  const press = (code, extra = {}) => {
    if (!extra.fast) clock.t += 300; // обычные нажатия не попадают под защиту от дребезга
    const ev = { code, key: code, target: { tagName: 'BODY' }, prevented: false, defaultPrevented: false, preventDefault() { this.prevented = true; this.defaultPrevented = true; }, ...extra };
    (listeners.keydown ?? []).forEach((f) => f(ev));
    return ev;
  };
  const release = (code) => { const ev = { code, prevented: false, preventDefault() { this.prevented = true; } }; (listeners.keyup ?? []).forEach((f) => f(ev)); return ev; };
  return { hk, press, release, clock, doc, setExplain: (v) => { open = v; }, listeners };
}
const btn = (name) => { const b = { name, clicks: 0, disabled: false, hidden: false, parentElement: null, dataset: {}, style: {}, tagName: 'BUTTON', click() { this.clicks++; } }; return b; };

test('карта: клавиша → действие по event.code (раскладка не важна), педаль PageDown/PageUp, «?» и H — окно', () => {
  const m = { Space: 'main', PageDown: 'main', KeyR: 'again', PageUp: 'again', Enter: 'next', ArrowLeft: 'slower', ArrowRight: 'faster', KeyL: 'loop', KeyW: 'wait', KeyS: 'mode', KeyM: 'metro', Slash: 'help', KeyH: 'help', KeyD: 'demo' };
  assert.deepEqual(KEYMAP, m);
  assert.equal(actionFor('KeyR'), 'again');
  assert.equal(actionFor('KeyQ'), null);
  assert.equal(actionFor('Escape'), null);
});

test('клавиша нажимает ту же кнопку; неизвестное и чужое — ничего', () => {
  const { hk, press } = setup();
  const b = Object.fromEntries(['main', 'again', 'next', 'demo', 'slower', 'faster', 'loop', 'wait', 'mode', 'metro'].map((n) => [n, btn(n)]));
  hk.bind(b);
  const codes = { main: ['Space', 'PageDown'], again: ['KeyR', 'PageUp'], next: ['Enter'], demo: ['KeyD'], slower: ['ArrowLeft'], faster: ['ArrowRight'], loop: ['KeyL'], wait: ['KeyW'], mode: ['KeyS'], metro: ['KeyM'] };
  for (const [n, cs] of Object.entries(codes)) for (const c of cs) { const before = b[n].clicks; const ev = press(c); assert.equal(b[n].clicks, before + 1, `${c} → ${n}`); assert.equal(ev.prevented, true); }
  const ev = press('KeyQ'); assert.equal(ev.prevented, false);
});

test('выключенная или спрятанная кнопка (и спрятанный родитель) блокирует клавишу, клавиша не гасится', () => {
  const { hk, press } = setup();
  const a = btn('a'), p = btn('p'), c = btn('c');
  a.disabled = true; p.hidden = true; c.parentElement = { hidden: true, parentElement: null };
  hk.bind({ main: a, again: p, next: c });
  for (const code of ['Space', 'KeyR', 'Enter']) { const ev = press(code); assert.equal(ev.prevented, false, code); }
  assert.deepEqual([a.clicks, p.clicks, c.clicks], [0, 0, 0]);
  assert.equal(isLive(btn('x')), true);
});

test('поле ввода и открытая карточка объяснения: клавиши игнорируются', () => {
  const t = setup();
  const b = btn('b'); t.hk.bind({ main: b });
  t.press('Space', { target: { tagName: 'INPUT' } }); t.press('Space', { target: { tagName: 'textarea' } });
  assert.equal(b.clicks, 0);
  t.setExplain(true); t.press('Space'); t.press('Enter');
  assert.equal(b.clicks, 0);
  t.setExplain(false); t.press('Space');
  assert.equal(b.clicks, 1);
  t.press('Space', { ctrlKey: true }); t.press('KeyR', { metaKey: true });
  assert.equal(b.clicks, 1, 'с Ctrl/Cmd не трогаем');
});

test('Escape ничего не делает, кроме закрытия окон приложения', () => {
  const t = setup();
  const b = btn('b'), home = btn('home'); t.hk.bind({ main: b, again: home });
  let closed = 0;
  const ev0 = t.press('Escape'); assert.equal(ev0.prevented, false);
  assert.deepEqual([b.clicks, home.clicks], [0, 0]);
  const off = t.hk.onEscape(() => { closed++; off(); });
  t.press('Escape'); t.press('Escape');
  assert.equal(closed, 1);
});

test('слои: верхний главнее, функция false отдаёт нижнему; unbind снимает; на «Отмена шага» ничего не остаётся', () => {
  const t = setup();
  const low = btn('low'), top = btn('top'), log = [];
  t.hk.bind({ again: low });
  const off = t.hk.bind({ again: () => { log.push('fn'); return false; }, main: top });
  t.press('KeyR'); assert.deepEqual([low.clicks, log], [1, ['fn']], 'false → нижний слой');
  t.press('Space'); assert.equal(top.clicks, 1);
  off();
  t.press('Space'); assert.equal(top.clicks, 1, 'после unbind кнопка не нажимается');
  t.press('KeyR'); assert.equal(low.clicks, 2);
  assert.equal(top.dataset.hk, undefined, 'подпись клавиши снята');
});

test('повтор клавиши при удержании не жмёт кнопку снова; keyup гасит активацию Space', () => {
  const t = setup();
  const b = btn('b'); t.hk.bind({ main: b });
  t.press('Space'); const rep = t.press('Space', { repeat: true });
  assert.equal(b.clicks, 1); assert.equal(rep.prevented, true);
  const up = t.release('Space'); assert.equal(up.prevented, true);
  t.press('Space'); assert.equal(b.clicks, 2);
  assert.equal(t.release('KeyZ').prevented, false);
});

test('Enter и Space на сфокусированной ЧУЖОЙ кнопке (например «Домой») не перехватываются', () => {
  const t = setup();
  const nxt = btn('next'); t.hk.bind({ next: nxt, main: btn('m') });
  const ev = t.press('Enter', { target: { tagName: 'BUTTON' } });
  assert.equal(nxt.clicks, 0); assert.equal(ev.prevented, false);
  t.press('Enter', { target: nxt }); assert.equal(nxt.clicks, 1);
});

test('окно клавиш: «?» и H открывают, повтор закрывает, Escape закрывает, пока открыто остальные клавиши молчат; кнопка ≥ 72 px по классу, список по-русски', () => {
  const t = setup();
  const b = btn('b'); t.hk.bind({ main: b });
  t.press('Slash');
  assert.equal(t.hk.helpOpen(), true);
  const overlay = t.doc.body.children.at(-1);
  assert.match(textOf(overlay), /Играть, Стоп, Дальше/); assert.match(textOf(overlay), /PageDown/);
  assert.ok(findAll(overlay, (e) => e.className?.includes('hk-ok')).length === 1);
  t.press('Space'); assert.equal(b.clicks, 0, 'под окном клавиша не работает');
  t.press('Escape'); assert.equal(t.hk.helpOpen(), false);
  t.press('KeyH'); assert.equal(t.hk.helpOpen(), true);
  t.press('Slash'); assert.equal(t.hk.helpOpen(), false);
  t.press('Escape'); // ничего не открыто: ничего не происходит
  t.press('Space'); assert.equal(b.clicks, 1);
  assert.ok(HELP_ROWS.every(([k, a]) => k && /[а-яё]/i.test(a)));
});

test('подсказки: hintVisible и класс body.kbd после первой физической клавиши; мышь с hover — сразу; обычный планшет — нет', () => {
  assert.equal(hintVisible({}), false);
  assert.equal(hintVisible({ sawKey: true }), true);
  assert.equal(hintVisible({ hoverFine: true }), true);
  const tablet = setup({ hover: false });
  assert.equal(tablet.doc.body.classList.has('kbd'), false);
  tablet.press('KeyQ');
  assert.equal(tablet.doc.body.classList.has('kbd'), true);
  const desk = setup({ hover: true });
  assert.equal(desk.doc.body.classList.has('kbd'), true);
});

test('подписи клавиш ставятся на кнопки при bind', () => {
  const t = setup();
  const g = btn('go'), r = btn('re');
  t.hk.bind({ main: g, again: r });
  assert.equal(g.dataset.hk, 'Пробел'); assert.equal(r.dataset.hk, 'R');
});

test('подпись клавиши только у верхней кнопки действия; после unbind возвращается нижней', () => {
  const t = setup();
  const low = btn('top-again'), up = btn('show-again');
  t.hk.bind({ again: low });
  assert.equal(low.dataset.hk, 'R');
  const off = t.hk.bind({ again: up });
  assert.equal(up.dataset.hk, 'R'); assert.equal(low.dataset.hk, undefined);
  off();
  assert.equal(low.dataset.hk, 'R'); assert.equal(up.dataset.hk, undefined);
});

test('event.defaultPrevented: уже обработанное нажатие пропускаем', () => {
  const t = setup(); const b = btn('b'); t.hk.bind({ main: b });
  t.press('Space', { defaultPrevented: true });
  assert.equal(b.clicks, 0);
});

test('кнопка вне документа и getComputedStyle даёт «»: падения нет, подпись ставится', () => {
  fakeDom();
  const doc = globalThis.document;
  const hk = createHotkeys({ doc, win: { matchMedia: () => ({ matches: false }), getComputedStyle: () => '' } });
  const b = btn('detached');
  assert.doesNotThrow(() => hk.bind({ main: b }));
  assert.equal(b.dataset.hk, 'Пробел');
});

test('дребезг: две нажатия Enter/PageDown за 250 мс — один шаг; через 250 мс снова работает', () => {
  const t = setup(); const b = btn('n'); t.hk.bind({ next: b, main: b });
  t.press('Enter'); const second = t.press('Enter', { fast: true });
  assert.equal(b.clicks, 1); assert.equal(second.prevented, true, 'глотаем');
  t.clock.t += 100; t.press('PageDown', { fast: true }); // другой код, но то же «вперёд» — своя защита по коду
  t.clock.t += 300; t.press('Enter', { fast: true });
  assert.equal(b.clicks, 3);
});

test('подпись: одна на кнопку (главное действие), нет подписи у функций, спрятанная кнопка без подписи, возвращается при показе', () => {
  const t = setup();
  const go = btn('go'), fn = () => true;
  t.hk.bind({ next: go, main: go, again: fn });
  assert.equal(go.dataset.hk, 'Пробел');
  go.hidden = true; t.hk.refresh();
  assert.equal(go.dataset.hk, undefined);
  go.hidden = false; t.press('KeyQ');
  assert.equal(go.dataset.hk, 'Пробел');
  const off = t.hk.bind({ main: btn('x') }); off();
  assert.equal(go.dataset.hk, 'Пробел');
});

test('{el, run}: спрятанный el пропускается, run=true глотает, слой ниже не вызывается', () => {
  const t = setup();
  const low = btn('low'), el = btn('el'); let ran = 0;
  t.hk.bind({ next: low });
  t.hk.bind({ next: { el, run: () => { ran++; return true; } } });
  t.press('Enter'); assert.deepEqual([ran, low.clicks], [1, 0]);
  el.hidden = true;
  t.press('Enter'); assert.deepEqual([ran, low.clicks], [1, 1]);
});

test('L/W/S на выключенной (но видимой) кнопке: короткая подсказка «Сначала ■ Стоп», действие не выполняется', () => {
  const t = setup();
  const loop = btn('loop'); loop.disabled = true; loop.getBoundingClientRect = () => ({ left: 10, top: 500, width: 100 });
  t.hk.bind({ loop });
  const ev = t.press('KeyL');
  assert.equal(loop.clicks, 0); assert.equal(ev.prevented, true);
  assert.match(textOf(t.doc.body.children.at(-1)), /Сначала ■ Стоп/);
  loop.hidden = true; // под итогом кнопки скрыты: подсказки нет
  const before = t.doc.body.children.length;
  t.press('KeyL'); assert.equal(t.doc.body.children.length, before);
});

test('не настоящая клавиша (IME, экранная клавиатура) не включает подсказки', () => {
  const t = setup({ hover: false });
  t.press('KeyQ', { key: 'Unidentified' }); t.press('KeyQ', { isComposing: true }); t.press('KeyQ', { keyCode: 229 });
  assert.equal(t.doc.body.classList.has('kbd'), false);
  t.press('KeyQ');
  assert.equal(t.doc.body.classList.has('kbd'), true);
});

test('чужой элемент с tabindex или role=button в фокусе: Enter/Space не перехватываются', () => {
  const t = setup(); const b = btn('b'); t.hk.bind({ next: b });
  const foreign = { tagName: 'DIV', closest: () => foreign };
  const ev = t.press('Enter', { target: foreign });
  assert.equal(b.clicks, 0); assert.equal(ev.prevented, false);
});

test('ползунок темпа — не поле ввода: после него Пробел, педаль и стрелки работают', async () => {
  const { isTextTarget } = await import('../app/js/ui/hotkeys.js');
  assert.equal(isTextTarget({ tagName: 'INPUT', type: 'range' }), false);
  assert.deepEqual([{ tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }].map(isTextTarget), [true, true, true, true]);
});

test('Пробел-стук: слой tap ловит Пробел раньше main, время берёт из события, дребезг не мешает', () => {
  const { hk, press } = setup();
  const main = btn('main'); hk.bind({ main });
  const taps = []; let on = true;
  const off = hk.bind({ tap: (t) => (on ? (taps.push(t), true) : false) });
  const ev = press('Space', { timeStamp: 5000 }); press('Space', { timeStamp: 5100, fast: true });
  assert.deepEqual(taps, [5000, 5100]); assert.equal(main.clicks, 0); assert.equal(ev.prevented, true);
  press('Space', { repeat: true, timeStamp: 5200 }); assert.equal(taps.length, 2, 'удержание — не стук');
  press('PageDown'); assert.equal(main.clicks, 1, 'педаль PageDown — по-прежнему «main»'); assert.equal(taps.length, 2);
  on = false; press('Space'); assert.equal(main.clicks, 2, 'стук не нужен — Пробел снова «main»');
  off(); on = true; press('Space'); assert.equal(main.clicks, 3);
});
test('окно «Клавиши» говорит, что Пробелом стучат в ритме', () => {
  assert.ok(HELP_ROWS.some(([k, t]) => /Пробел/.test(k) && /стук/i.test(t)));
});
