import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoice } from '../app/js/audio/voice.js';
import { textHash } from '../app/js/core/hash.js';

// say() ждёт textHash (асинхронный crypto) до создания Audio/utterance, поэтому ждём условие опросом, а не фиксированным тиком
const until = async (cond, ms = 1000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('условие не наступило за ' + ms + ' мс');
    await new Promise((r) => setTimeout(r, 2));
  }
};

function install({ manifest = {}, cancelFiresEvents = false } = {}) {
  const audios = [];
  const spoken = [];
  globalThis.fetch = async () => ({ ok: true, json: async () => manifest });
  globalThis.Audio = class {
    constructor(url) { this.url = url; this.volume = 1; this.paused = false; audios.push(this); }
    play() { return Promise.resolve(); }
    pause() { this.paused = true; } // не вызывает ended/error — как в браузере
  };
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  globalThis.speechSynthesis = {
    getVoices: () => [{ lang: 'ru-RU', name: 'ru' }],
    speak(u) { spoken.push(u); },
    cancel() { if (cancelFiresEvents) spoken.forEach((u) => u.onerror?.()); },
  };
  return { audios, spoken };
}

test('stop во время mp3 → say резолвится', async () => {
  const text = 'Привет';
  const { audios } = install({ manifest: { a: await textHash(text) } });
  const v = createVoice();
  await v.load();
  const p = v.say({ id: 'a', text });
  await until(() => audios.length === 1);
  assert.equal(audios.length, 1);
  v.stop();
  await p;
  assert.ok(audios[0].paused);
});

test('новый say прерывает старый: старый резолвится, onSpeaking false→true', async () => {
  const ta = 'Один', tb = 'Два';
  const { audios } = install({ manifest: { a: await textHash(ta), b: await textHash(tb) } });
  const v = createVoice();
  await v.load();
  const ev = [];
  v.onSpeaking((s) => ev.push(s));
  const p1 = v.say({ id: 'a', text: ta });
  await until(() => audios.length === 1);
  const p2 = v.say({ id: 'b', text: tb });
  await p1;
  await until(() => audios.length === 2 && ev.length >= 3);
  assert.deepEqual(ev, [true, false, true]);
  assert.equal(audios.length, 2);
  audios[1].onended();
  await p2;
  assert.deepEqual(ev, [true, false, true, false]);
});

test('stop во время речи → резолвится, даже если cancel() молчит', async () => {
  const { spoken } = install({ cancelFiresEvents: false });
  const v = createVoice();
  await v.load();
  const p = v.say({ id: 'zz', text: 'Нет в манифесте' });
  await until(() => spoken.length === 1);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].lang, 'ru-RU');
  v.stop();
  await p;
});

test('речь завершается по onend', async () => {
  const { spoken } = install();
  const v = createVoice();
  await v.load();
  const p = v.say({ text: 'x' });
  await until(() => spoken.length === 1);
  spoken[0].onend();
  await p;
});

test('страховочный таймер: 4 с для короткого текста', async (t) => {
  const { spoken } = install();
  const realSet = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...a) => { delays.push(ms); return realSet(ms >= 4000 ? () => fn() : fn, ms >= 4000 ? 1 : ms, ...a); };
  try {
    const v = createVoice();
    await v.load();
    await v.say({ text: 'Короткая' }); // onend не приходит → резолв по таймеру
    assert.equal(spoken.length, 1);
    assert.ok(delays.includes(4000));
    delays.length = 0;
    await v.say({ text: 'x'.repeat(500) });
    assert.ok(delays.includes(25000));
  } finally { globalThis.setTimeout = realSet; }
});
