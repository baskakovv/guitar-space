// Вход звука: список для Папиной панели и строка состояния (микрофон планшета или звуковая карта).
import test from 'node:test';
import assert from 'node:assert/strict';
import { inputChoices, inputStatus } from '../app/js/core/audio-input.js';

const dev = (deviceId, label, kind = 'audioinput') => ({ deviceId, label, kind });

test('inputChoices: первым микрофон планшета, дальше входы; выходы и «default»/«communications» не показываем', () => {
  const list = inputChoices([dev('default', 'По умолчанию'), dev('communications', 'Связь'), dev('mic1', 'Встроенный микрофон'), dev('usb1', 'USB Audio'), dev('out1', 'Динамик', 'audiooutput')], null);
  assert.deepEqual(list.map((c) => c.id), [null, 'mic1', 'usb1']);
  assert.equal(list[0].label, '🎤 Микрофон планшета');
  assert.equal(list[0].on, true);
  assert.equal(list[2].label, '🎸 USB Audio');
  assert.equal(list[2].on, false);
});
test('inputChoices: выбранный вход отмечен; пустые имена → «Вход 1», «Вход 2»', () => {
  const list = inputChoices([dev('a', ''), dev('b', '')], 'b');
  assert.deepEqual(list.map((c) => c.label), ['🎤 Микрофон планшета', '🎸 Вход 1', '🎸 Вход 2']);
  assert.deepEqual(list.map((c) => c.on), [false, false, true]);
});
test('inputStatus: что слышит Аккордий', () => {
  assert.equal(inputStatus('builtin', null), '🎤 Микрофон планшета');
  assert.equal(inputStatus('cable', 'USB Audio'), '🎸 Звуковая карта: USB Audio');
  assert.equal(inputStatus('fallback', 'USB Audio'), '⚠️ Карта «USB Audio» не найдена — слушаю микрофон планшета');
  assert.equal(inputStatus(null, null), '🎤 Микрофон ещё не включён');
});

import { levelZone, heardText } from '../app/js/core/audio-input.js';
test('levelZone: тихо / норма / перегруз по уровню сигнала (rms)', () => {
  assert.equal(levelZone(0.001), 'low');   // −60 дБ
  assert.equal(levelZone(0.05), 'ok');     // −26 дБ
  assert.equal(levelZone(0.8), 'hot');     // −2 дБ: карта перегружена, громкость записи убавить
  assert.equal(levelZone(0), 'low');
});
test('heardText: открытая струна называется по номеру, остальное — нотой', () => {
  assert.equal(heardText(64), 'Слышу 1-ю струну (ми)');
  assert.equal(heardText(40), 'Слышу 6-ю струну (ми)');
  assert.equal(heardText(55), 'Слышу 3-ю струну (соль)');
  assert.match(heardText(60), /^Слышу ноту /);
});

import { channelVerdict, trackLine } from '../app/js/core/audio-input.js';
test('channelVerdict: по пиковым уровням каналов — где звук гитары', () => {
  assert.equal(channelVerdict([0.0001, 0.0002]), 'Тишина в обоих каналах');
  assert.equal(channelVerdict([0.05, 0.0001]), 'Звук только в ЛЕВОМ канале');
  assert.equal(channelVerdict([0.0001, 0.05]), 'Звук только в ПРАВОМ канале');
  assert.equal(channelVerdict([0.05, 0.03]), 'Звук в обоих каналах');
  assert.equal(channelVerdict([0.05]), 'Один канал (моно): звук есть');
  assert.equal(channelVerdict([0]), 'Один канал (моно): тишина');
});
test('trackLine: что за вход у Аккордия и жив ли он', () => {
  const track = { label: 'USB-Audio', readyState: 'live', muted: false, getSettings: () => ({ channelCount: 1, sampleRate: 48000 }) };
  assert.equal(trackLine(track), 'USB-Audio · работает · 1 кан. · 48000 Гц');
  assert.equal(trackLine({ ...track, readyState: 'ended', getSettings: () => ({}) }), 'USB-Audio · ОТКЛЮЧЁН');
  assert.equal(trackLine({ ...track, muted: true }), 'USB-Audio · работает · нет данных (muted) · 1 кан. · 48000 Гц');
  assert.equal(trackLine(null), 'нет (микрофон не включён)');
});
