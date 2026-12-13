import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../app/sw-lib.js';
import { initSw, updateNow } from '../app/js/core/sw-register.js';

const { cacheKey, rangeResponse, pool } = globalThis.SWLIB;
const TOOL = fileURLToPath(new URL('../tools/build_precache.py', import.meta.url));
const SW = fileURLToPath(new URL('../app/sw.js', import.meta.url));
const tmps = [];
after(() => tmps.forEach((d) => rmSync(d, { recursive: true, force: true })));

// ---------- rangeResponse ----------
const mk = () => new Response(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), { headers: { 'Content-Type': 'audio/mpeg' } });
const bytes = async (r) => [...new Uint8Array(await r.arrayBuffer())];

test('range: bytes=2-4', async () => {
  const r = await rangeResponse(mk(), 'bytes=2-4');
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('Content-Range'), 'bytes 2-4/10');
  assert.equal(r.headers.get('Accept-Ranges'), 'bytes');
  assert.deepEqual(await bytes(r), [2, 3, 4]);
});
test('range: open-ended и суффикс', async () => {
  const a = await rangeResponse(mk(), 'bytes=7-');
  assert.deepEqual(await bytes(a), [7, 8, 9]);
  const b = await rangeResponse(mk(), 'bytes=-3');
  assert.equal(b.headers.get('Content-Range'), 'bytes 7-9/10');
  const c = await rangeResponse(mk(), 'bytes=8-100');
  assert.equal(c.headers.get('Content-Range'), 'bytes 8-9/10');
});
test('range: 416 с Content-Type', async () => {
  const r = await rangeResponse(mk(), 'bytes=50-60');
  assert.equal(r.status, 416);
  assert.equal(r.headers.get('Content-Range'), 'bytes */10');
  assert.equal(r.headers.get('Content-Type'), 'audio/mpeg');
});
test('range: multi-range и мусор -> целиком 200', async () => {
  for (const h of ['bytes=0-1,4-5', 'items=0-1', 'bytes=-']) {
    const r = await rangeResponse(mk(), h);
    assert.equal(r.status, 200, h);
    assert.equal((await bytes(r)).length, 10);
  }
});

// ---------- cacheKey ----------
const SCOPE = 'https://x.github.io/guitar-space/';
test('cacheKey: навигация и query', () => {
  const idx = SCOPE + 'index.html';
  assert.equal(cacheKey(SCOPE + '?dev=1&silent=1', SCOPE, 'navigate'), idx);
  assert.equal(cacheKey(SCOPE, SCOPE, 'cors'), idx);
  assert.equal(cacheKey(SCOPE + 'index.html?x=1', SCOPE, 'cors'), idx);
  assert.equal(cacheKey(SCOPE + 'js/main.js?v=2', SCOPE, 'cors'), SCOPE + 'js/main.js');
});

test('pool: лимит параллелизма и первая ошибка', async () => {
  let cur = 0; let max = 0;
  await pool([...Array(20).keys()], 4, async () => { cur++; max = Math.max(max, cur); await new Promise((r) => setTimeout(r, 2)); cur--; });
  assert.ok(max <= 4 && max > 1);
  await assert.rejects(pool([1, 2, 3], 2, async (x) => { if (x === 2) throw new Error('boom'); }), /boom/);
});

// ---------- build_precache на синтетическом дереве ----------
function tree(content) {
  const d = mkdtempSync(join(tmpdir(), 'pc-tree-')); tmps.push(d);
  mkdirSync(join(d, 'js')); mkdirSync(join(d, 'dev')); mkdirSync(join(d, 'mic-test')); mkdirSync(join(d, 'content'));
  writeFileSync(join(d, 'index.html'), content);
  writeFileSync(join(d, 'js/a.js'), 'a');
  writeFileSync(join(d, 'dev/x.html'), 'dev');
  writeFileSync(join(d, 'mic-test/i.html'), 'mic');
  writeFileSync(join(d, 'content/_draft.json'), '{}');
  writeFileSync(join(d, 'content/ok.json'), '{}');
  writeFileSync(join(d, 'precache.json'), 'old');
  copyFileSync(SW, join(d, 'sw.js'));
  return d;
}
const run = (root, ...extra) => {
  const out = join(root, '..', `pc-out-${Math.random().toString(36).slice(2)}.json`); tmps.push(out);
  execFileSync('python3', [TOOL, '--root', root, '--out', out, ...extra], { stdio: 'pipe' });
  return JSON.parse(readFileSync(out, 'utf8'));
};

test('build_precache: исключения и детерминизм', () => {
  const d = tree('one');
  const a = run(d); const b = run(d);
  assert.deepEqual(a, b);
  assert.deepEqual(a.files, ['content/ok.json', 'index.html', 'js/a.js']);
});
test('build_precache: версия зависит от содержимого', () => {
  assert.notEqual(run(tree('one')).version, run(tree('two')).version);
});
test('build_precache --stamp-sw: разные версии в sw.js, идемпотентно', () => {
  const d1 = tree('one'); const d2 = tree('two');
  const v1 = run(d1, '--stamp-sw').version; const v2 = run(d2, '--stamp-sw').version;
  const s1 = readFileSync(join(d1, 'sw.js'), 'utf8'); const s2 = readFileSync(join(d2, 'sw.js'), 'utf8');
  assert.ok(s1.includes(`const VERSION = '${v1}';`));
  assert.ok(s2.includes(`const VERSION = '${v2}';`));
  assert.notEqual(s1, s2);
  assert.equal(run(d1, '--stamp-sw').version, v1); // повторный запуск не меняет версию
});

// ---------- initSw на фейковом DOM ----------
function fakeEnv({ controller, waiting = true, now = () => 0 }) {
  const body = { dataset: { screen: 'lesson' } };
  const created = [];
  const doc = {
    body, head: { append() {} }, hidden: false, addEventListener() {},
    createElement: () => { const el = { classList: { _s: new Set(), toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } } }; created.push(el); return el; },
  };
  doc.body.append = () => {};
  const swl = {}; const regl = {};
  const posted = [];
  const waitingW = { state: 'installed', postMessage: (m) => posted.push(m), ls: [], addEventListener: (e, f) => { waitingW.ls.push(f); }, on: () => waitingW.ls.forEach((f) => f()) };
  const reg = { waiting: waiting ? waitingW : null, installing: null, addEventListener: (e, f) => { regl[e] = f; }, updates: 0, update: async () => { reg.updates++; } };
  const nav = { serviceWorker: { controller: controller ? {} : null, register: async () => reg, addEventListener: (e, f) => { swl[e] = f; } } };
  let obs = null; let reloads = 0; let tick = null;
  return { doc, nav, swl, regl, reg, posted, waitingW, interval: () => tick, created, get banner() { return created.find((c) => c.id === 'sw-update'); }, setObs: () => obs, obsFn: () => obs, reloads: () => reloads,
    opts: { loc: { hostname: 'x.github.io', search: '' }, nav, doc, now, reload: () => { reloads++; }, timers: { setTimeout() {}, setInterval: (f) => { tick = f; } }, observe: (b, f) => { obs = f; } } };
}

test('initSw: баннер только на home, SKIP_WAITING, reload при hadController', async () => {
  const e = fakeEnv({ controller: true });
  await initSw(e.opts);
  const banner = e.banner;
  assert.equal(banner.classList.contains('show'), false); // на уроке не показываем
  e.doc.body.dataset.screen = 'home'; e.obsFn()();
  assert.equal(banner.classList.contains('show'), true);
  banner.onclick();
  assert.deepEqual(e.posted, [{ type: 'SKIP_WAITING' }]);
  e.swl.controllerchange();
  assert.equal(e.reloads(), 1);
  e.swl.controllerchange();
  assert.equal(e.reloads(), 1);
  // redundant -> баннер прячется
  e.waitingW.state = 'redundant'; e.waitingW.on();
  assert.equal(banner.classList.contains('show'), false);
});
test('initSw: первая установка (нет controller) не перезагружает и баннер не нужен', async () => {
  const e = fakeEnv({ controller: false });
  await initSw(e.opts);
  e.doc.body.dataset.screen = 'home'; e.obsFn()();
  assert.equal(e.banner.classList.contains('show'), false);
  e.swl.controllerchange();
  assert.equal(e.reloads(), 0);
});

// ---------- кнопка «🔄 Проверить обновление» в папиной панели ----------
/** Воркер, который ставится: state меняется через set(), подписчики statechange получают событие. */
function newWorker(state = 'installing') {
  const ls = []; const posted = [];
  const w = { state, posted, postMessage: (m) => posted.push(m), addEventListener: (e, f) => { if (e === 'statechange') ls.push(f); }, set(st) { w.state = st; ls.forEach((f) => f()); } };
  return w;
}
const quick = { settleMs: 20, timeoutMs: 200 };

test('updateNow: без service worker (localhost) — nosw', async () => {
  const e = fakeEnv({ controller: true });
  await initSw({ ...e.opts, loc: { hostname: 'localhost', search: '' } });
  assert.equal(await updateNow(quick), 'nosw');
});
test('updateNow: обновление уже скачано (ждёт) — SKIP_WAITING, applying', async () => {
  const e = fakeEnv({ controller: true });
  await initSw(e.opts);
  assert.equal(await updateNow(quick), 'applying');
  assert.deepEqual(e.posted, [{ type: 'SKIP_WAITING' }]);
  e.waitingW.state = 'activated'; e.reg.waiting = null; e.reg.active = e.waitingW; e.waitingW.on(); // как в браузере
  assert.equal(e.reloads(), 1, 'новая версия встала — перезапуск');
  e.swl.controllerchange();
  assert.equal(e.reloads(), 1, 'второй раз не перезапускаем');
  assert.equal(await updateNow(quick), 'latest', 'после установки «скачано» больше не повторяется');
});
test('updateNow: новой версии на сайте нет — latest', async () => {
  const e = fakeEnv({ controller: true, waiting: false });
  await initSw(e.opts);
  const before = e.reg.updates;
  assert.equal(await updateNow(quick), 'latest');
  assert.equal(e.reg.updates, before + 1, 'спросили сайт');
});
test('updateNow: нашлась новая версия, скачалась — SKIP_WAITING, applying', async () => {
  const e = fakeEnv({ controller: true, waiting: false });
  await initSw(e.opts);
  const w = newWorker();
  e.reg.update = async () => { e.reg.installing = w; e.regl.updatefound?.(); setTimeout(() => { e.reg.installing = null; e.reg.waiting = w; w.set('installed'); }, 30); };
  assert.equal(await updateNow(quick), 'applying');
  assert.deepEqual(w.posted, [{ type: 'SKIP_WAITING' }]);
  w.set('activated');
  assert.equal(e.reloads(), 1, 'перезапуск и без смены контроллера (первая установка на этой странице)');
});
test('updateNow: новая версия нашлась чуть позже update() (updatefound) — тоже ставится', async () => {
  const e = fakeEnv({ controller: true, waiting: false });
  await initSw(e.opts);
  const w = newWorker();
  e.reg.update = async () => { setTimeout(() => { e.reg.installing = w; e.regl.updatefound(); setTimeout(() => w.set('installed'), 10); }, 5); };
  assert.equal(await updateNow(quick), 'applying');
  assert.deepEqual(w.posted, [{ type: 'SKIP_WAITING' }]);
});
test('updateNow: установка упала (файл не скачался) — failed; зависла — timeout; нет сети — offline', async () => {
  const e = fakeEnv({ controller: true, waiting: false });
  await initSw(e.opts);
  const w = newWorker();
  e.reg.update = async () => { e.reg.installing = w; setTimeout(() => w.set('redundant'), 10); };
  assert.equal(await updateNow(quick), 'failed');
  assert.deepEqual(w.posted, []);
  e.reg.update = async () => { e.reg.installing = newWorker(); };
  assert.equal(await updateNow(quick), 'timeout');
  e.reg.update = async () => { throw new TypeError('Failed to fetch'); };
  e.reg.installing = null;
  assert.equal(await updateNow(quick), 'offline');
});
test('initSw: таймеры по умолчанию вызываются без чужого this (в браузере obj.setInterval() — Illegal invocation)', async () => {
  const e = fakeEnv({ controller: true });
  const real = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval };
  const strict = (name) => function (...a) { if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation'); return name === 'i' ? 1 : 2; };
  globalThis.setInterval = strict('i'); globalThis.setTimeout = strict('t');
  try {
    const { timers, ...opts } = e.opts;
    await initSw(opts); // без подмены таймеров — как в приложении
  } finally { Object.assign(globalThis, real); }
  assert.equal(await updateNow({ settleMs: 20, timeoutMs: 200 }), 'applying', 'initSw дошла до конца: кнопка видит service worker');
});

test('initSw: сама проверяет обновление каждые 30 минут и при входе на главный (не чаще раза в 5 минут)', async () => {
  let t = 0;
  const e = fakeEnv({ controller: true, waiting: false, now: () => t });
  await initSw(e.opts);
  const n0 = e.reg.updates;
  e.doc.body.dataset.screen = 'home'; e.obsFn()();
  assert.equal(e.reg.updates, n0, 'только что проверяли при запуске');
  t = 6 * 60 * 1000; e.obsFn()();
  assert.equal(e.reg.updates, n0 + 1, 'вернулись на главный через 6 минут — проверили');
  t += 60 * 1000; e.obsFn()();
  assert.equal(e.reg.updates, n0 + 1, 'через минуту — не дёргаем сайт');
  t += 30 * 60 * 1000; e.interval()();
  assert.equal(e.reg.updates, n0 + 2, 'раз в 30 минут — даже если экран не гаснет');
});

// ---------- обработчики sw.js в node:vm ----------
import vm from 'node:vm';
const ORIGIN = 'https://x.github.io';
const SC = ORIGIN + '/guitar-space/';

function loadSw({ version = 'v1', files = {}, existing = [], net = {}, entries = null, seed = {}, failFirst = {}, statuses = {}, bodies = {} } = {}) {
  const stores = new Map(existing.map((n) => [n, new Map()]));
  for (const [n, m] of Object.entries(seed)) stores.set(n, new Map(Object.entries(m).map(([k, v]) => [k.startsWith('http') ? k : SC + k, new Response(v)])));
  const attempts = {};
  const mkCache = (m) => ({
    put: async (k, r) => { m.set(typeof k === 'string' ? k : k.url, r); },
    match: async (k) => { const r = m.get(typeof k === 'string' ? k : k.url); return r ? r.clone() : undefined; },
  });
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); return mkCache(stores.get(n)); },
  };
  const netCalls = [];
  const fetchStub = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    netCalls.push(url);
    if (url.endsWith('precache.json')) return new Response(JSON.stringify({ version, files: Object.keys(files), ...(entries ? { entries } : {}) }));
    const path = url.replace(SC, '');
    attempts[path] = (attempts[path] ?? 0) + 1;
    if (failFirst[path] && attempts[path] <= failFirst[path]) throw new TypeError('network');
    if (statuses[path]?.length) return new Response('x', { status: statuses[path].shift() });
    if (bodies[path]?.length) return new Response(bodies[path].shift());
    if (path in net) return net[path];
    if (path in files) return files[path] === 404 ? new Response('no', { status: 404 }) : new Response(files[path]);
    return new Response('net:' + url);
  };
  const handlers = {};
  const self = {
    registration: { scope: SC }, location: { origin: ORIGIN }, crypto: globalThis.crypto,
    addEventListener: (t, f) => { handlers[t] = f; },
    clients: { claim: async () => {} }, skipWaiting() {},
  };
  const src = readFileSync(SW, 'utf8').replace("const VERSION = '__VERSION__';", `const VERSION = '${version}';`);
  const sandbox = {
    self, caches, fetch: fetchStub, URL, Response, Request, Headers, console, setTimeout: (f) => setTimeout(f, 0), crypto: globalThis.crypto, AbortSignal,
    importScripts: (f) => vm.runInContext(readFileSync(fileURLToPath(new URL('../app/' + f, import.meta.url)), 'utf8'), sandbox),
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  const run = async (type, ev = {}) => { let p; handlers[type]({ ...ev, waitUntil: (x) => { p = x; } }); return p; };
  const doFetch = async (url, { mode = 'cors', range } = {}) => {
    let p; let handled = false;
    handlers.fetch({ request: { url, method: 'GET', mode, headers: { get: (h) => (h === 'range' ? range ?? null : null) } }, respondWith: (x) => { handled = true; p = x; } });
    return handled ? p : null;
  };
  return { stores, run, doFetch, netCalls, attempts };
}

test('sw install: 404 -> reject, чужого кэша не остаётся', async () => {
  const w = loadSw({ files: { 'index.html': 'i', 'js/a.js': 404 } });
  await assert.rejects(w.run('install'));
  assert.equal(w.stores.has('akkordiy-v1'), false);
});
test('sw install: успех кладёт все файлы', async () => {
  const w = loadSw({ files: { 'index.html': 'i', 'js/a.js': 'a' } });
  await w.run('install');
  // плюс служебная запись с хэшами файлов (для копирования из кэша при следующем обновлении)
  assert.deepEqual([...w.stores.get('akkordiy-v1').keys()].sort(), [SC + 'index.html', SC + 'js/a.js', SC + 'precache-sha.json']);
});
test('sw activate: удаляет чужие akkordiy-*, не трогает остальное, без сети', async () => {
  const w = loadSw({ existing: ['akkordiy-old', 'akkordiy-v1', 'akkordiy-older', 'other-cache'] });
  await w.run('activate');
  assert.deepEqual([...w.stores.keys()].sort(), ['akkordiy-v1', 'other-cache']);
  assert.equal(w.netCalls.length, 0);
});
test('sw fetch: кэш, навигация с query, сеть, Range', async () => {
  const w = loadSw({ files: { 'index.html': 'INDEX', 'audio/a.mp3': '0123456789' } });
  await w.run('install'); w.netCalls.length = 0;
  const text = async (r) => (await r).text();
  assert.equal(await text(w.doFetch(SC + 'audio/a.mp3?x=1')), '0123456789');
  assert.equal(await text(w.doFetch(SC + '?dev=1&silent=1', { mode: 'navigate' })), 'INDEX');
  assert.equal(w.netCalls.length, 0);
  const r = await w.doFetch(SC + 'audio/a.mp3', { range: 'bytes=2-4' });
  assert.equal(r.status, 206);
  assert.equal(await r.text(), '234');
  assert.equal(await text(w.doFetch(SC + 'video/v.mp4')), 'net:' + SC + 'video/v.mp4'); // не в кэше -> сеть
  assert.equal(await w.doFetch('https://other.example/x.js'), null); // чужой origin: SW не вмешивается
  assert.equal(await w.doFetch(SC + 'sw.js'), null);
});

// ---------- обновление: копия неизменённого, повторы, целостность ----------
import { createHash } from 'node:crypto';
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16);
const SHA = 'precache-sha.json';
test('sw install: неизменённые файлы копируются из прежнего кэша, качается только изменённое', async () => {
  const w = loadSw({
    version: 'v2', files: { 'index.html': 'NEW', 'js/a.js': 'A', 'js/b.js': 'B2' },
    entries: [{ url: 'index.html', sha: sha('NEW') }, { url: 'js/a.js', sha: sha('A') }, { url: 'js/b.js', sha: sha('B2') }],
    seed: { 'akkordiy-v1': { 'index.html': 'OLD', 'js/a.js': 'A', 'js/b.js': 'B1', [SHA]: JSON.stringify({ 'index.html': sha('OLD'), 'js/a.js': sha('A'), 'js/b.js': sha('B1') }) } },
  });
  await w.run('install');
  const got = w.netCalls.filter((u) => !u.endsWith('precache.json')).map((u) => u.replace(SC, '')).sort();
  assert.deepEqual(got, ['index.html', 'js/b.js'], 'js/a.js взят из старого кэша');
  const n = w.stores.get('akkordiy-v2');
  assert.equal(await n.get(SC + 'js/a.js').text(), 'A');
  assert.equal(await n.get(SC + 'js/b.js').text(), 'B2');
  assert.deepEqual(JSON.parse(await n.get(SC + SHA).text()), { 'index.html': sha('NEW'), 'js/a.js': sha('A'), 'js/b.js': sha('B2') });
});
const E = (files) => Object.entries(files).map(([url, c]) => ({ url, sha: sha(c) }));
test('sw install: старый кэш без precache-sha.json — качаем всё', async () => {
  const files = { 'index.html': 'i', 'js/a.js': 'a' };
  const w = loadSw({ version: 'v2', files, entries: E(files), seed: { 'akkordiy-v1': { 'js/a.js': 'a' } } });
  await w.run('install');
  assert.equal(w.netCalls.filter((u) => !u.endsWith('precache.json')).length, 2);
});
test('sw install: битая карта sha (не JSON / массив) — качаем всё, установка не падает', async () => {
  for (const bad of ['{oops', '[1,2]', '"x"']) {
    const files = { 'js/a.js': 'a' };
    const w = loadSw({ version: 'v2', files, entries: E(files), seed: { 'akkordiy-v1': { 'js/a.js': 'a', [SHA]: bad } } });
    await w.run('install');
    assert.equal(w.netCalls.filter((u) => !u.endsWith('precache.json')).length, 1, bad);
  }
});
test('sw install: запись есть в карте, но файла нет в старом кэше — докачиваем', async () => {
  const files = { 'js/a.js': 'a' };
  const w = loadSw({ version: 'v2', files, entries: E(files), seed: { 'akkordiy-v1': { [SHA]: JSON.stringify({ 'js/a.js': sha('a') }) } } });
  await w.run('install');
  assert.equal(await w.stores.get('akkordiy-v2').get(SC + 'js/a.js').text(), 'a');
  assert.equal(w.netCalls.filter((u) => u.endsWith('js/a.js')).length, 1);
});
test('sw install: копия из старого кэша с чужим содержимым (sha не совпал) не переезжает, файл качается заново', async () => {
  const files = { 'js/a.js': 'GOOD' };
  const w = loadSw({ version: 'v2', files, entries: E(files), seed: { 'akkordiy-v1': { 'js/a.js': 'TAMPERED', [SHA]: JSON.stringify({ 'js/a.js': sha('GOOD') }) } } });
  await w.run('install');
  assert.equal(await w.stores.get('akkordiy-v2').get(SC + 'js/a.js').text(), 'GOOD');
  assert.equal(w.netCalls.filter((u) => u.endsWith('js/a.js')).length, 1);
});
test('sw install: скачанный файл не совпал по sha — повторы, потом падение, кэша нет; верный со второй попытки проходит', async () => {
  const bad = loadSw({ version: 'v2', files: { 'js/a.js': 'WRONG' }, entries: [{ url: 'js/a.js', sha: sha('RIGHT') }] });
  await assert.rejects(bad.run('install'), /sha/);
  assert.equal(bad.attempts['js/a.js'], 3, 'несовпадение повторяется как сетевая ошибка');
  assert.equal(bad.stores.has('akkordiy-v2'), false);
  const flaky = loadSw({ version: 'v2', files: { 'js/a.js': 'x' }, entries: [{ url: 'js/a.js', sha: sha('RIGHT') }], bodies: { 'js/a.js': ['WRONG', 'RIGHT'] } });
  await flaky.run('install');
  assert.equal(flaky.attempts['js/a.js'], 2);
  assert.equal(await flaky.stores.get('akkordiy-v2').get(SC + 'js/a.js').text(), 'RIGHT');
});
test('sw install: редирект и HTML вместо картинки отвергаются, null sha проверку пропускает', async () => {
  const redirected = () => { const r = new Response('x'); Object.defineProperty(r, 'redirected', { value: true }); return r; };
  const w1 = loadSw({ version: 'v2', files: { 'img/a.png': 'x' }, net: { 'img/a.png': redirected() } });
  await assert.rejects(w1.run('install'), /редирект/);
  const w2 = loadSw({ version: 'v2', files: { 'img/a.png': 'x' }, net: { 'img/a.png': new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) } });
  await assert.rejects(w2.run('install'), /HTML/);
  const w3 = loadSw({ version: 'v2', files: { 'index.html': '<html></html>' }, net: { 'index.html': new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }) } });
  await w3.run('install'); // html-файл и без sha в списке — нормально
  assert.equal(w3.stores.has('akkordiy-v2'), true);
});
test('sw install: 408 и 429 повторяются, 404 нет', async () => {
  for (const st of [408, 429]) {
    const w = loadSw({ version: 'v2', files: { 'js/a.js': 'a' }, statuses: { 'js/a.js': [st, st] } });
    await w.run('install');
    assert.equal(w.attempts['js/a.js'], 3, String(st));
  }
  const w = loadSw({ version: 'v2', files: { 'js/a.js': 'a' }, statuses: { 'js/a.js': [404] } });
  await assert.rejects(w.run('install'));
  assert.equal(w.attempts['js/a.js'], 1);
});
test('sw install: без sha в списке (старый формат) качает всё, как раньше', async () => {
  const w = loadSw({ version: 'v2', files: { 'index.html': 'i', 'js/a.js': 'a' }, seed: { 'akkordiy-v1': { 'js/a.js': 'old' } } });
  await w.run('install');
  assert.equal(w.netCalls.filter((u) => !u.endsWith('precache.json')).length, 2);
});
test('sw install: сбой сети повторяется (дважды), потом успех', async () => {
  const w = loadSw({ files: { 'index.html': 'i', 'js/a.js': 'a' }, failFirst: { 'js/a.js': 2 } });
  await w.run('install');
  assert.equal(w.attempts['js/a.js'], 3);
  assert.equal(await w.stores.get('akkordiy-v1').get(SC + 'js/a.js').text(), 'a');
});
test('sw install: три сбоя подряд — установка падает, неполного кэша нет, прежний цел', async () => {
  const w = loadSw({ version: 'v2', files: { 'index.html': 'i', 'js/a.js': 'a' }, failFirst: { 'js/a.js': 99 }, seed: { 'akkordiy-v1': { 'index.html': 'old' } } });
  await assert.rejects(w.run('install'));
  assert.equal(w.stores.has('akkordiy-v2'), false);
  assert.equal(w.stores.has('akkordiy-v1'), true);
  assert.equal(w.attempts['js/a.js'], 3, 'исходная попытка и два повтора');
});
test('sw install: 404 не повторяется', async () => {
  const w = loadSw({ files: { 'index.html': 'i', 'js/a.js': 404 } });
  await assert.rejects(w.run('install'));
  assert.equal(w.attempts['js/a.js'], 1);
});
test('SWLIB.planInstall и withRetry', async () => {
  const { planInstall, withRetry } = globalThis.SWLIB;
  const p = planInstall([{ url: 'a', sha: '1' }, { url: 'b', sha: '2' }, { url: 'c' }], { a: '1', b: 'x', c: 'z' });
  assert.deepEqual(p.copy.map((e) => e.url), ['a']);
  assert.deepEqual(p.fetchList.map((e) => e.url), ['b', 'c']);
  assert.deepEqual(planInstall([{ url: 'a', sha: '1' }], null).fetchList.length, 1);
  let n = 0; const slept = [];
  assert.equal(await withRetry(async () => { if (++n < 3) throw new Error('x'); return 'ok'; }, { sleep: async (ms) => slept.push(ms) }), 'ok');
  assert.deepEqual(slept, [500, 1500]);
});
test('build_precache: entries с sha для каждого файла, files для совместимости', () => {
  const a = run(tree('one')); const b = run(tree('two'));
  assert.deepEqual(a.entries.map((e) => e.url), a.files);
  for (const e of a.entries) assert.match(e.sha, /^[0-9a-f]{16}$/);
  const change = b.entries.filter((e, i) => a.entries[i]?.url === e.url && a.entries[i].sha !== e.sha);
  assert.ok(change.length >= 1, 'sha меняется вместе с файлом');
});
