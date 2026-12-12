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

// Фальшивый Web Audio: mp3 играет BufferSource → Gain → output (мастер-шина). «audios» — запущенные источники.
function install({ manifest = {}, cancelFiresEvents = false, decodeFails = false } = {}) {
  const audios = [];
  const spoken = [];
  const fetched = [];
  const output = { name: 'master', inputs: [] };
  globalThis.fetch = async (url) => {
    fetched.push(url);
    return { ok: true, json: async () => manifest, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  const ctx = {
    state: 'running',
    resume: async () => {},
    decodeAudioData: (data) => (decodeFails ? Promise.reject(new Error('bad mp3')) : Promise.resolve({ duration: 1.2 })),
    createGain: () => ({ gain: { value: 1 }, connect(d) { d.inputs?.push(this); this.dest = d; return d; }, disconnect() {} }),
    createBufferSource: () => {
      const src = {
        buffer: null, stopped: false, onended: null,
        connect(d) { this.dest = d; return d; },
        start() { audios.push(src); },
        stop() { src.stopped = true; }, // в тесте onended после stop не приходит — say всё равно должен завершиться
      };
      return src;
    },
  };
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  globalThis.speechSynthesis = {
    getVoices: () => [{ lang: 'ru-RU', name: 'ru' }],
    speak(u) { spoken.push(u); },
    cancel() { if (cancelFiresEvents) spoken.forEach((u) => u.onerror?.()); },
  };
  const make = () => createVoice({ ctx, output });
  return { audios, spoken, fetched, output, ctx, make };
}

test('stop во время mp3 → say резолвится', async () => {
  const text = 'Привет';
  const { audios, make } = install({ manifest: { a: await textHash(text) } });
  const v = make();
  await v.load();
  const p = v.say({ id: 'a', text });
  await until(() => audios.length === 1);
  assert.equal(audios.length, 1);
  v.stop();
  await p;
  assert.ok(audios[0].stopped);
});

test('новый say прерывает старый: старый резолвится, onSpeaking false→true', async () => {
  const ta = 'Один', tb = 'Два';
  const { audios, make } = install({ manifest: { a: await textHash(ta), b: await textHash(tb) } });
  const v = make();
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
  const { spoken, make } = install({ cancelFiresEvents: false });
  const v = make();
  await v.load();
  const p = v.say({ id: 'zz', text: 'Нет в манифесте' });
  await until(() => spoken.length === 1);
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].lang, 'ru-RU');
  v.stop();
  await p;
});

test('речь завершается по onend', async () => {
  const { spoken, make } = install();
  const v = make();
  await v.load();
  const p = v.say({ text: 'x' });
  await until(() => spoken.length === 1);
  spoken[0].onend();
  await p;
});

test('страховочный таймер: 4 с для короткого текста', async (t) => {
  const { spoken, make } = install();
  const realSet = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...a) => { delays.push(ms); return realSet(ms >= 4000 ? () => fn() : fn, ms >= 4000 ? 1 : ms, ...a); };
  try {
    const v = make();
    await v.load();
    await v.say({ text: 'Короткая' }); // onend не приходит → резолв по таймеру
    assert.equal(spoken.length, 1);
    assert.ok(delays.includes(4000));
    delays.length = 0;
    await v.say({ text: 'x'.repeat(500) });
    assert.ok(delays.includes(25000));
  } finally { globalThis.setTimeout = realSet; }
});

test('mp3 идёт в мастер-шину (опора AEC); source: mp3 → null', async () => {
  const text = 'Шина';
  const { audios, output, make } = install({ manifest: { a: await textHash(text) } });
  const v = make();
  await v.load();
  const p = v.say({ id: 'a', text });
  await until(() => audios.length === 1);
  assert.equal(v.source, 'mp3');
  assert.equal(audios[0].dest.dest, output, 'источник → громкость → мастер');
  v.setVolume(0.5);
  assert.equal(audios[0].dest.gain.value, 0.5);
  audios[0].onended();
  await p;
  assert.equal(v.source, null);
});

test('mp3 не расшифровался → speechSynthesis (source: speech)', async () => {
  const text = 'Сломанный файл';
  const { audios, spoken, make } = install({ manifest: { a: await textHash(text) }, decodeFails: true });
  const v = make();
  await v.load();
  const p = v.say({ id: 'a', text });
  await until(() => spoken.length === 1);
  assert.equal(audios.length, 0);
  assert.equal(v.source, 'speech');
  spoken[0].onend();
  await p;
});

test('расшифрованная фраза кешируется: второй раз без загрузки', async () => {
  const text = 'Повтор';
  const { audios, fetched, make } = install({ manifest: { a: await textHash(text) } });
  const v = make();
  await v.load();
  for (let i = 0; i < 2; i++) {
    const p = v.say({ id: 'a', text });
    await until(() => audios.length === i + 1);
    audios[i].onended();
    await p;
  }
  assert.equal(fetched.filter((u) => u.endsWith('a.mp3')).length, 1);
});

test('кэш расшифрованных фраз: не больше 8 (LRU)', async () => {
  const texts = Array.from({ length: 10 }, (_, i) => `Фраза ${i}`);
  const manifest = {};
  for (let i = 0; i < texts.length; i++) manifest[`p${i}`] = await textHash(texts[i]);
  const { audios, fetched, make } = install({ manifest });
  const v = make();
  await v.load();
  const mp3 = () => fetched.filter((u) => /\.mp3/.test(u)).length;
  const sayAt = async (i) => {
    const before = audios.length;
    v.say({ id: `p${i}`, text: texts[i] });
    await until(() => audios.length === before + 1);
  };
  for (let i = 0; i < 10; i++) await sayAt(i); // в кэше остались 2…9
  assert.equal(mp3(), 10);
  await sayAt(9); await sayAt(2); // недавние: из кэша
  assert.equal(mp3(), 10, 'недавние фразы не качаются заново');
  await sayAt(0); // вытеснена
  assert.equal(mp3(), 11, 'вытесненная фраза качается заново');
  v.stop();
});

test('зависший fetch mp3: через таймаут abort и ответ через speechSynthesis', async () => {
  const text = 'Привет';
  const { spoken, make, ctx, output } = install({ manifest: { a: await textHash(text) } });
  let aborted = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (url, opts) => (String(url).endsWith('.mp3')
    ? new Promise((_, rej) => { opts?.signal?.addEventListener('abort', () => { aborted = true; rej(new Error('aborted')); }); })
    : origFetch(url, opts));
  const v = createVoice({ ctx, output, fetchTimeoutMs: 60 });
  await v.load();
  const p = v.say({ id: 'a', text });
  await until(() => spoken.length === 1, 1500);
  assert.equal(aborted, true, 'запрос оборван AbortController');
  spoken[0].onend?.();
  await p;
});

test('тихий режим (громкость 0): speechSynthesis не вызывается, say всё равно завершается', async () => {
  const { spoken, make } = install({ manifest: {} });
  const v = make();
  await v.load();
  v.setVolume(0);
  const t0 = Date.now();
  await v.say({ id: 'zz', text: 'Привет' });
  assert.equal(spoken.length, 0);
  assert.ok(Date.now() - t0 >= 500, 'выдержана примерная длительность');
});

test('prefetch: расшифровывает до 3 реплик из манифеста, остальные и без озвучки пропускает', async () => {
  const lines = await Promise.all(['Раз', 'Два', 'Три', 'Четыре'].map(async (t, i) => ({ id: `p${i}`, text: t, h: await textHash(t) })));
  const { fetched, make } = install({ manifest: Object.fromEntries(lines.map((l) => [l.id, l.h])) });
  const v = make();
  await v.load();
  fetched.length = 0;
  await v.prefetch([...lines.map(({ id, text }) => ({ id, text })), { text: 'без id' }]);
  assert.deepEqual(fetched.filter((u) => u.endsWith('.mp3')).length, 3);
  await v.prefetch([{ id: 'nope', text: 'нет в манифесте' }]); // не падает
});

test('say и prefetch одной реплики: файл качается один раз (общий запрос), в LRU попадает свежим', async () => {
  const text = 'Один раз';
  const { fetched, make } = install({ manifest: { a: await textHash(text) } });
  const v = make();
  await v.load();
  fetched.length = 0;
  const pre = v.prefetch([{ id: 'a', text }]);
  const say = v.say({ id: 'a', text });
  await pre;
  await until(() => true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetched.filter((u) => u.endsWith('a.mp3')).length, 1);
  v.stop(); await say;
});
