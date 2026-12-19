// Звуковая карта появилась или пропала, пока игра открыта: микрофон сам переходит на неё или на микрофон планшета
// (app/js/audio/mic.js). Раньше карта, не найденная при запуске, ждала перезапуска, а выдернутая — оставляла тишину.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMic } from '../app/js/audio/mic.js';

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

function setup({ card = false, inputId = 'card', worklet = false } = {}) {
  let present = card;
  const changeFns = [];
  const mkStream = (kind) => {
    const ended = [];
    const track = {
      kind, readyState: 'live', stopped: false,
      stop() { this.stopped = true; this.readyState = 'ended'; },
      addEventListener: (t, f) => { if (t === 'ended') ended.push(f); },
      end() { this.readyState = 'ended'; ended.forEach((f) => f()); },
    };
    return { kind, track, getTracks: () => [track], getAudioTracks: () => [track] };
  };
  const opened = [];
  const md = {
    getUserMedia: async (c) => {
      const want = c.audio.deviceId?.exact;
      if (want && !present) throw Object.assign(new Error('нет карты'), { name: 'OverconstrainedError' });
      const s = mkStream(want ? 'card' : 'default');
      opened.push(s);
      return s;
    },
    addEventListener: (t, f) => { if (t === 'devicechange') changeFns.push(f); },
  };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: md }, configurable: true, writable: true });
  const sources = [];
  let wnode = null;
  class FakeWorklet { constructor() { this.port = { postMessage() {}, onmessage: null }; wnode = this; } connect() {} }
  const ctx = {
    state: 'running', sampleRate: 44100, currentTime: 0,
    resume: async () => {},
    audioWorklet: worklet ? { addModule: async () => {} } : undefined,
    createMediaStreamSource: (stream) => {
      const n = { stream, to: [], disconnected: false, connect(d, out = 0, inp = 0) { this.to.push({ d, inp }); return d; }, disconnect() { this.disconnected = true; } };
      sources.push(n);
      return n;
    },
    createAnalyser: () => ({ fftSize: 0, getFloatTimeDomainData() {}, connect() {} }),
  };
  const mic = createMic(ctx, {
    inputId: () => inputId, setInterval: () => 1, now: () => 0,
    ...(worklet ? { reference: { connect() {} }, AudioWorkletNode: FakeWorklet, workletUrl: 'w.js', latencyWaitMs: 0, latencyRecheck: false } : {}),
  });
  const change = async () => { changeFns.forEach((f) => f()); await flush(); };
  return {
    mic, opened, sources, get node() { return wnode; },
    plug: async () => { present = true; await change(); },
    unplug: async () => { present = false; opened.filter((s) => s.kind === 'card').forEach((s) => s.track.end()); await change(); },
    change,
  };
}

test('карты не было при запуске — её вставили: Аккордий сам слушает карту, прежний поток закрыт', async () => {
  const s = setup({ card: false, worklet: true });
  await s.mic.start();
  assert.equal(s.mic.input, 'fallback');
  const first = s.sources[0];
  await s.plug();
  assert.equal(s.mic.input, 'cable');
  assert.equal(s.mic.stream, s.opened.at(-1));
  assert.equal(s.mic.stream.kind, 'card');
  assert.equal(s.opened[0].track.stopped, true, 'поток микрофона планшета закрыт');
  assert.equal(first.disconnected, true);
  const now = s.sources.at(-1);
  assert.equal(now.to[0].d, first.to[0].d, 'новый вход — в тот же анализатор');
  assert.ok(now.to.some((e) => e.d === s.node && e.inp === 0), 'и во вход 0 подавителя эха');
});

test('карту выдернули посреди игры — слушаем микрофон планшета, а не тишину; вставили обратно — снова карта', async () => {
  const s = setup({ card: true });
  await s.mic.start();
  assert.equal(s.mic.input, 'cable');
  await s.unplug();
  assert.equal(s.mic.input, 'fallback');
  assert.equal(s.mic.stream.kind, 'default');
  await s.plug();
  assert.equal(s.mic.input, 'cable');
  assert.equal(s.mic.stream.kind, 'card');
});

test('устройства сменились, а выбранной карты всё нет — поток прежний, лишний сразу закрыт', async () => {
  const s = setup({ card: false });
  await s.mic.start();
  const was = s.mic.stream;
  await s.change();
  assert.equal(s.mic.input, 'fallback');
  assert.equal(s.mic.stream, was);
  assert.equal(s.opened.length, 2);
  assert.equal(s.opened[1].track.stopped, true);
});

test('карта не выбрана: дорожка микрофона кончилась — открываем заново; смены устройств её не трогают', async () => {
  const s = setup({ inputId: null });
  await s.mic.start();
  assert.equal(s.mic.input, 'builtin');
  await s.change();
  assert.equal(s.opened.length, 1, 'смена устройств при живом микрофоне — ничего не открываем');
  s.opened[0].track.end();
  await flush();
  assert.equal(s.mic.input, 'builtin');
  assert.equal(s.opened.length, 2);
  assert.equal(s.mic.stream, s.opened[1]);
});
