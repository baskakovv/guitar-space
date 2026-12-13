// Песенник: хранилище песен (IndexedDB) и входящие файлы (Cache API).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeIndexedDB } from './fixtures/fake-idb.mjs';
import { createSongbook } from '../app/js/store/songbook.js';
import { listInbox, readInbox, dropInbox } from '../app/js/songbook/inbox.js';
import '../app/sw-lib.js';

const { SHARE_CACHE, PREFIX, isSongFile, handleShare } = globalThis.SWLIB;
const rec = (id, o = {}) => ({ id, title: `Песня ${id}`, dateISO: '2026-12-13', onShelf: false, isNew: true, source: `${id}.gp5`, bars: { green: [], yellow: [], red: [] }, model: { tracks: [1, 2, 3] }, fileHash: 'abc', ...o });

test('songbook: put/get/list — лёгкие строки без модели, новые сверху; база akkordiy-songbook v1', async () => {
  const idb = fakeIndexedDB();
  const sb = createSongbook(idb);
  await sb.put(rec('custom:a', { addedAt: 1 }));
  await sb.put(rec('custom:b', { addedAt: 2 }));
  assert.deepEqual(idb.opened[0], ['akkordiy-songbook', 1]);
  assert.deepEqual(await sb.list(), [
    { id: 'custom:b', title: 'Песня custom:b', dateISO: '2026-12-13', onShelf: false, isNew: true, source: 'custom:b.gp5' },
    { id: 'custom:a', title: 'Песня custom:a', dateISO: '2026-12-13', onShelf: false, isNew: true, source: 'custom:a.gp5' },
  ]);
  assert.deepEqual(await sb.getModel('custom:a'), { tracks: [1, 2, 3] });
  assert.equal(await sb.get('custom:нет'), null);
});
test('songbook: put того же id заменяет запись; setShelf, markSeen, remove', async () => {
  const sb = createSongbook(fakeIndexedDB());
  await sb.put(rec('custom:a'));
  await sb.put(rec('custom:a', { title: 'Другое' }));
  assert.equal((await sb.list()).length, 1);
  await sb.setShelf('custom:a', true);
  await sb.markSeen('custom:a');
  const r = await sb.get('custom:a');
  assert.equal(r.title, 'Другое');
  assert.equal(r.onShelf, true);
  assert.equal(r.isNew, false);
  await sb.remove('custom:a');
  assert.deepEqual(await sb.list(), []);
});
test('songbook: exportAll → importAll на чистой базе даёт те же песни', async () => {
  const a = createSongbook(fakeIndexedDB());
  await a.put(rec('custom:a'));
  await a.put(rec('custom:b', { onShelf: true }));
  const json = await a.exportAll();
  assert.equal(JSON.parse(json).app, 'akkordiy-songbook');
  const b = createSongbook(fakeIndexedDB());
  assert.equal(await b.importAll(json), 2);
  assert.deepEqual((await b.list()).map((x) => x.id).sort(), ['custom:a', 'custom:b']);
  assert.equal((await b.get('custom:b')).onShelf, true);
  await assert.rejects(b.importAll('{"app":"другое"}'), /не файл песенника/);
});
test('songbook: нехватка места — ошибка с quota: true', async () => {
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  const sb = createSongbook(fakeIndexedDB({ commitFail: quota }));
  await assert.rejects(sb.put(rec('custom:a')), (e) => e.quota === true);
});

// ---------- входящие файлы ----------
function fakeCaches() {
  const store = new Map();
  const keyOf = (k) => (typeof k === 'string' ? k : k.url);
  return {
    store,
    async open(name) {
      if (!store.has(name)) store.set(name, new Map());
      const m = store.get(name);
      return {
        put: async (k, res) => { m.set(keyOf(k), res); },
        match: async (k) => m.get(keyOf(k))?.clone(),
        keys: async () => [...m.keys()].map((url) => new Request(url)),
        delete: async (k) => m.delete(keyOf(k)),
      };
    },
  };
}
test('isSongFile и имя кэша входящих (его не удаляет обновление приложения)', () => {
  assert.equal(isSongFile('X.GPX'), true);
  assert.equal(isSongFile('a.gp'), true);
  assert.equal(isSongFile('song.mid'), true);
  assert.equal(isSongFile('a.txt'), false);
  assert.equal(SHARE_CACHE, 'share-inbox');
  assert.ok(!SHARE_CACHE.startsWith(PREFIX));
});
test('handleShare: два файла → оба во входящих, редирект 303 на ?share=1; список, чтение, удаление', async () => {
  const caches = fakeCaches();
  const form = new FormData();
  form.append('files', new File([new Uint8Array([1, 2, 3])], 'Кузнечик.gp5'));
  form.append('files', new File([new Uint8Array([9])], 'b.txt'));
  const res = await handleShare(new Request('https://x.test/app/share-target', { method: 'POST', body: form }), caches, 1000);
  assert.equal(res.status, 303);
  assert.match(res.headers.get('Location'), /\/app\/\?share=1$/);
  assert.equal(caches.store.get('share-inbox').size, 2);
  const list = await listInbox(caches);
  assert.deepEqual(list.map((x) => [x.name, x.ok]), [['Кузнечик.gp5', true], ['b.txt', false]]);
  assert.deepEqual([...(await readInbox(list[0].key, caches))], [1, 2, 3]);
  await dropInbox(list[0].key, caches);
  assert.equal((await listInbox(caches)).length, 1);
});
test('handleShare: не форма — редирект на ?share=0', async () => {
  const res = await handleShare(new Request('https://x.test/app/share-target', { method: 'POST', body: 'мусор', headers: { 'Content-Type': 'text/plain' } }), fakeCaches(), 1);
  assert.equal(res.status, 303);
  assert.match(res.headers.get('Location'), /\?share=0$/);
});

// --- финальная проверка: модель файла отдельно ---
test('финал: модель файла лежит отдельно — list() и get() её не читают; getModel отдаёт; remove убирает оба', async () => {
  const idb = fakeIndexedDB();
  const sb = createSongbook(idb);
  await sb.put(rec('custom:a'));
  idb.touched.length = 0;
  await sb.list();
  const g = await sb.get('custom:a');
  assert.deepEqual([...new Set(idb.touched)], ['songs']);
  assert.equal(g.model, undefined);
  assert.equal(g.fileHash, 'abc');
  assert.deepEqual(await sb.getModel('custom:a'), { tracks: [1, 2, 3] });
  await sb.remove('custom:a');
  assert.equal(await sb.getModel('custom:a'), null);
});
test('финал: экспорт несёт модели, импорт раскладывает их обратно; запись без custom: не принимается', async () => {
  const a = createSongbook(fakeIndexedDB());
  await a.put(rec('custom:a'));
  const b = createSongbook(fakeIndexedDB());
  await b.importAll(await a.exportAll());
  assert.deepEqual(await b.getModel('custom:a'), { tracks: [1, 2, 3] });
  assert.equal((await b.get('custom:a')).model, undefined);
  await assert.rejects(b.importAll(JSON.stringify({ app: 'akkordiy-songbook', v: 1, songs: [{ id: 'elochka', title: 'x' }] })), /не файл песенника/);
});
