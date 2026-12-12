import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoice } from '../app/js/audio/voice.js';
import { textHash } from '../app/js/core/hash.js';

const tick = () => new Promise((r) => setTimeout(r, 5));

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
  await tick();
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
  await tick();
  const p2 = v.say({ id: 'b', text: tb });
  await p1;
  await tick();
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
  await tick();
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
  await tick();
  spoken[0].onend();
  await p;
});
