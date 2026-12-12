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
  const hk = createHotkeys({ doc, win: { matchMedia: () => ({ matches: hover }), getComputedStyle: () => ({ position: 'relative' }) }, isExplainOpen: () => open });
  hk.install();
  const press = (code, extra = {}) => {
    const ev = { code, key: code, target: { tagName: 'BODY' }, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
    (listeners.keydown ?? []).forEach((f) => f(ev));
    return ev;
  };
  const release = (code) => { const ev = { code, prevented: false, preventDefault() { this.prevented = true; } }; (listeners.keyup ?? []).forEach((f) => f(ev)); return ev; };
  return { hk, press, release, doc, setExplain: (v) => { open = v; }, listeners };
}
const btn = (name) => { const b = { name, clicks: 0, disabled: false, hidden: false, parentElement: null, dataset: {}, style: {}, tagName: 'BUTTON', click() { this.clicks++; } }; return b; };

test('карта: клавиша → действие по event.code (раскладка не важна), педаль PageDown/PageUp, «?» и H — окно', () => {
  const m = { Space: 'main', PageDown: 'main', KeyR: 'again', PageUp: 'again', Enter: 'next', ArrowLeft: 'slower', ArrowRight: 'faster', KeyL: 'loop', KeyW: 'wait', KeyS: 'mode', KeyM: 'metro', Slash: 'help', KeyH: 'help' };
  assert.deepEqual(KEYMAP, m);
  assert.equal(actionFor('KeyR'), 'again');
  assert.equal(actionFor('KeyQ'), null);
  assert.equal(actionFor('Escape'), null);
});

test('клавиша нажимает ту же кнопку; неизвестное и чужое — ничего', () => {
  const { hk, press } = setup();
  const b = Object.fromEntries(['main', 'again', 'next', 'slower', 'faster', 'loop', 'wait', 'mode', 'metro'].map((n) => [n, btn(n)]));
  hk.bind(b);
  const codes = { main: ['Space', 'PageDown'], again: ['KeyR', 'PageUp'], next: ['Enter'], slower: ['ArrowLeft'], faster: ['ArrowRight'], loop: ['KeyL'], wait: ['KeyW'], mode: ['KeyS'], metro: ['KeyM'] };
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
  assert.match(textOf(overlay), /Играть \/ Стоп/); assert.match(textOf(overlay), /PageDown/);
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
