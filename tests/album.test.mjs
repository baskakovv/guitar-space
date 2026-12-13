// Космический альбом: хранилище (IndexedDB через подделку), формат даты и длительности, логика записи.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeIndexedDB } from './fixtures/fake-idb.mjs';
import { createAlbum, isQuotaError } from '../app/js/store/album.js';
import { dateRu, durationText, durationWords, lessonLabel, perfLabel } from '../app/js/core/album-format.js';
import { pickMime, createRecTimer } from '../app/js/steps/record-logic.js';

const blob = (s) => new Blob([s], { type: 'audio/webm' });

test('album: add/list/get/remove, list без blob, по порядку добавления (новые сверху)', async () => {
  const idb = fakeIndexedDB();
  const a = createAlbum(idb);
  assert.deepEqual(await a.list(), []);
  const id1 = await a.add({ blob: blob('one'), title: 'До', lessonId: 'K3', dateISO: '2026-12-12', seconds: 15 });
  const id2 = await a.add({ blob: blob('two'), title: 'Ёлочка', lessonId: 'Z6', dateISO: '2026-12-20', seconds: 35 });
  assert.notEqual(id1, id2);
  const list = await a.list();
  assert.deepEqual(list.map((x) => x.title), ['Ёлочка', 'До']);
  assert.deepEqual(Object.keys(list[0]).sort(), ['dateISO', 'id', 'lessonId', 'seconds', 'title']);
  const got = await a.get(id1);
  assert.equal(await got.text(), 'one');
  await a.remove(id1);
  assert.deepEqual((await a.list()).map((x) => x.id), [id2]);
  await assert.rejects(() => a.get(id1), /нет записи/);
});
test('album: выступление хранит kind, stars, level, tempo; у старых записей этих полей нет', async () => {
  const a = createAlbum(fakeIndexedDB());
  await a.add({ blob: blob('old'), title: 'Моя музыка', lessonId: 'K3', dateISO: '2026-12-12', seconds: 10 });
  await a.add({ blob: blob('perf'), title: 'В лесу родилась ёлочка', lessonId: 'Z6', dateISO: '2026-12-13', seconds: 31, kind: 'perf', stars: 2, level: 'green', tempo: 60 });
  const [perf, old] = await a.list();
  assert.equal(perf.kind, 'perf');
  assert.equal(perf.stars, 2);
  assert.equal(perf.level, 'green');
  assert.equal(perf.tempo, 60);
  assert.equal(old.kind, undefined);
  assert.equal(old.stars, undefined);
});
test('perfLabel: «⭐⭐⭐ выступление» для выступления, пусто для остального', () => {
  assert.equal(perfLabel({ kind: 'perf', stars: 3 }), '⭐⭐⭐ выступление');
  assert.equal(perfLabel({ kind: 'perf', stars: 2 }), '⭐⭐ выступление');
  assert.equal(perfLabel({}), '');
  assert.equal(perfLabel({ title: 'Моя музыка' }), '');
});
test('album: база akkordiy, хранилище album, версия поднята до 2 (прогресс в localStorage, чужих сторов нет)', async () => {
  const idb = fakeIndexedDB();
  await createAlbum(idb).list();
  assert.deepEqual(idb.opened[0], ['akkordiy', 2]);
});
test('album: переполнение хранилища распознаётся и не теряется', async () => {
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  const a = createAlbum(fakeIndexedDB({ failAdd: quota }));
  await assert.rejects(() => a.add({ blob: blob('x'), title: 'T', lessonId: 'K3', dateISO: '2026-12-12', seconds: 1 }), (e) => isQuotaError(e) && e.quota === true);
  assert.equal(isQuotaError(new Error('другое')), false);
});
test('album: без indexedDB — понятная ошибка, а не падение', async () => {
  await assert.rejects(() => createAlbum(undefined).list(), /альбом недоступен/);
});

test('dateRu и durationText', () => {
  assert.equal(dateRu('2026-12-12'), '12 декабря');
  assert.equal(dateRu('2027-01-01'), '1 января');
  assert.equal(dateRu('2026-05-03'), '3 мая');
  assert.equal(dateRu('мусор'), '');
  assert.equal(durationText(35), '0:35');
  assert.equal(durationText(75), '1:15');
  assert.equal(durationText(0.4), '0:00');
  assert.equal(durationText(-3), '0:00');
});

test('pickMime: первый поддерживаемый, webm/opus раньше mp4, иначе пустая строка', () => {
  const sup = (set) => (m) => set.includes(m);
  assert.equal(pickMime(sup(['audio/webm;codecs=opus', 'audio/mp4'])), 'audio/webm;codecs=opus');
  assert.equal(pickMime(sup(['audio/mp4'])), 'audio/mp4');
  assert.equal(pickMime(sup([])), '');
});

test('createRecTimer: считает время, пауза не считается, автостоп по seconds', () => {
  const t = createRecTimer({ seconds: 10 });
  t.tick(4000);
  assert.equal(t.elapsedSec(), 4); assert.equal(t.done(), false); assert.equal(t.leftSec(), 6);
  t.pause(); t.tick(5000);
  assert.equal(t.elapsedSec(), 4, 'пауза (карточка объяснения) не идёт в запись');
  t.resume(); t.tick(5900);
  assert.equal(t.done(), false);
  t.tick(200);
  assert.equal(t.done(), true);
  assert.equal(t.elapsedSec(), 10, 'не больше seconds');
  t.reset(); assert.equal(t.elapsedSec(), 0); assert.equal(t.done(), false);
});

test('album: запрос удался, а фиксация прервана квотой — add отклоняется как quota, запись не появляется', async () => {
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  const a = createAlbum(fakeIndexedDB({ commitFail: quota }));
  await assert.rejects(() => a.add({ blob: blob('x'), title: 'T', lessonId: 'K3', dateISO: '2026-12-12', seconds: 1 }), (e) => e.quota === true);
});
test('album: remove несуществующего id не падает; remove при прерванной фиксации отклоняется', async () => {
  const a = createAlbum(fakeIndexedDB());
  await a.remove(999);
  assert.deepEqual(await a.list(), []);
  const bad = createAlbum(fakeIndexedDB({ commitFail: Object.assign(new Error('x'), { name: 'AbortError' }) }));
  await assert.rejects(() => bad.remove(1));
});
test('album: смена версии базы другой вкладкой сбрасывает соединение и оно открывается заново', async () => {
  const idb = fakeIndexedDB();
  const a = createAlbum(idb);
  await a.list();
  assert.equal(idb.opened.length, 1);
  idb.lastDb.onversionchange?.();
  await a.list();
  assert.equal(idb.opened.length, 2);
});
test('lessonLabel и durationWords', () => {
  assert.equal(lessonLabel('K3'), 'урок К.3');
  assert.equal(lessonLabel('Z10'), 'урок З.10');
  assert.equal(lessonLabel(''), '');
  assert.equal(lessonLabel('xyz'), '');
  assert.equal(durationWords(15), '15 секунд');
  assert.equal(durationWords(1), '1 секунда');
  assert.equal(durationWords(22), '22 секунды');
  assert.equal(durationWords(75), '1 минута 15 секунд');
  assert.equal(durationWords(120), '2 минуты');
});

test('album: onblocked — запрос отклонён, а позже удавшееся соединение закрывается; следующий вызов открывает заново', async () => {
  const idb = fakeIndexedDB({ blockFirst: true });
  const a = createAlbum(idb);
  await assert.rejects(() => a.list(), /занят/);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(idb.lastDb.closed, 1, 'запоздавшее соединение закрыто');
  assert.deepEqual(await a.list(), []);
  assert.equal(idb.opened.length, 2);
});
