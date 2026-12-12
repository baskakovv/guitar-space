// Экран альбома: гонка нажатий ▶ (трек A, потом B, пока загрузка A не завершилась).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom, byLabel, findAll } from './fixtures/fake-dom.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, ms = 2000) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) throw new Error('until'); await sleep(5); } };

test('album ui: ▶ на A, затем на B до ответа get(A): играет только B, URL для A не создаётся, второго Audio нет', async () => {
  const dom = fakeDom();
  const audios = [], urls = [], revoked = [];
  globalThis.Audio = class { constructor(u) { this.src = u; this.paused = true; audios.push(this); } play() { this.paused = false; this.onplay?.(); return Promise.resolve(); } pause() { this.paused = true; this.onpause?.(); } };
  const realCreate = URL.createObjectURL, realRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (b) => { const u = `blob:${urls.length}`; urls.push([u, b.__tag]); return u; };
  URL.revokeObjectURL = (u) => revoked.push(u);
  let releaseA;
  const blobs = { 1: Object.assign(new Blob(['a']), { __tag: 'A' }), 2: Object.assign(new Blob(['b']), { __tag: 'B' }) };
  const gateA = new Promise((r) => { releaseA = r; });
  const tracks = [{ id: 2, title: 'B', lessonId: 'K3', dateISO: '2026-12-12', seconds: 5 }, { id: 1, title: 'A', lessonId: 'K3', dateISO: '2026-12-12', seconds: 5 }];
  const L = { start: { id: 's', text: 's' }, empty: { id: 'e', text: 'e' }, playfail: { id: 'p', text: 'p' }, broken: { id: 'b', text: 'b' }, deleted: { id: 'd', text: 'd' }, dlfail: { id: 'x', text: 'x' }, delfail: { id: 'y', text: 'y' } };
  const app = { silent: true, audio: {}, content: { common: { album: L } }, akkordiy: { pose() {}, say() {} },
    album: { list: async () => tracks, get: async (id) => { if (id === 1) await gateA; return blobs[id]; }, remove: async () => {} } };
  const { albumScreen, unmountAlbum } = await import('../app/js/ui/album.js');
  const el = dom('div');
  albumScreen(el, {}, app);
  await until(() => findAll(el, (e) => e.attrs?.['aria-label']?.startsWith('Играть')).length === 2);
  const play = (title) => findAll(el, (e) => e.attrs?.['aria-label'] === `Играть: ${title}`)[0];
  play('A').click();
  play('B').click();
  await until(() => audios.length === 1);
  releaseA(); await sleep(30);
  assert.equal(audios.length, 1, 'второй Audio не создан');
  assert.deepEqual(urls.map((u) => u[1]), ['B'], 'URL для A не создавался');
  assert.equal(audios[0].paused, false);
  unmountAlbum();
  URL.createObjectURL = realCreate; URL.revokeObjectURL = realRevoke;
});
