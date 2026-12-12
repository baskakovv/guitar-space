import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeMic, bindDevKeys } from '../app/js/audio/fake-mic.js';

function collect(mic) {
  const ev = { note: [], onset: [], level: [] };
  for (const k of Object.keys(ev)) mic.on(k, (e) => ev[k].push(e));
  return ev;
}

test('start() -> ok, state ok', async () => {
  const m = createFakeMic();
  assert.equal(m.state, 'off');
  assert.equal(await m.start(), 'ok');
  assert.equal(m.state, 'ok');
});

test('emitString(6): one onset ~82.41 and note midi 40', () => {
  const m = createFakeMic(); const ev = collect(m);
  m.emitString(6);
  assert.equal(ev.onset.length, 1);
  assert.ok(Math.abs(ev.onset[0].freq - 82.41) < 0.05);
  assert.equal(typeof ev.onset[0].tMs, 'number');
  assert.equal(ev.note.length, 1);
  assert.equal(ev.note[0].midi, 40);
  assert.ok(Math.abs(ev.note[0].cents) < 1);
});

test('emitClap: onset with freq null', () => {
  const m = createFakeMic(); const ev = collect(m);
  m.emitClap();
  assert.equal(ev.onset.length, 1);
  assert.equal(ev.onset[0].freq, null);
  assert.equal(ev.note.length, 0);
});

test('emitFreq: arbitrary frequency, cents deviation', () => {
  const m = createFakeMic(); const ev = collect(m);
  m.emitFreq(440 * Math.pow(2, 20 / 1200));
  assert.equal(ev.note[0].midi, 69);
  assert.ok(Math.abs(ev.note[0].cents - 20) < 0.5);
  assert.equal(ev.onset.length, 1);
});

test('mute/unmute', () => {
  const m = createFakeMic(); const ev = collect(m);
  m.mute(); assert.equal(m.muted, true);
  m.emitString(1); m.emitClap();
  assert.equal(ev.onset.length + ev.note.length, 0);
  m.unmute(); assert.equal(m.muted, false);
  m.emitString(1);
  assert.equal(ev.onset.length, 1);
});

test('unsubscribe works', () => {
  const m = createFakeMic(); let n = 0;
  const off = m.on('onset', () => n++);
  m.emitClap(); off(); m.emitClap();
  assert.equal(n, 1);
});

test('bindDevKeys: 1-6 and space, unbind', () => {
  const m = createFakeMic(); const ev = collect(m);
  const handlers = [];
  const target = { addEventListener: (t, f) => handlers.push([t, f]), removeEventListener: (t, f) => { const i = handlers.findIndex(h => h[1] === f); if (i >= 0) handlers.splice(i, 1); } };
  const unbind = bindDevKeys(m, target);
  const press = (key) => handlers.forEach(([, f]) => f({ key, preventDefault() {} }));
  press('3'); press(' ');
  assert.equal(ev.onset.length, 2);
  assert.ok(Math.abs(ev.onset[0].freq - 196) < 0.1);
  assert.equal(ev.onset[1].freq, null);
  unbind();
  assert.equal(handlers.length, 0);
});
