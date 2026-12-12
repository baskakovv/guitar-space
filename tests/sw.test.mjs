import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../app/sw-lib.js';
import { initSw } from '../app/js/core/sw-register.js';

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
function fakeEnv({ controller }) {
  const body = { dataset: { screen: 'lesson' } };
  const created = [];
  const doc = {
    body, head: { append() {} }, hidden: false, addEventListener() {},
    createElement: () => { const el = { classList: { _s: new Set(), toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } } }; created.push(el); return el; },
  };
  doc.body.append = () => {};
  const swl = {}; const regl = {};
  const posted = [];
  const waitingW = { state: 'installed', postMessage: (m) => posted.push(m), addEventListener: (e, f) => { waitingW.on = f; } };
  const reg = { waiting: waitingW, installing: null, addEventListener: (e, f) => { regl[e] = f; }, update: async () => {} };
  const nav = { serviceWorker: { controller: controller ? {} : null, register: async () => reg, addEventListener: (e, f) => { swl[e] = f; } } };
  let obs = null; let reloads = 0;
  return { doc, nav, swl, posted, waitingW, created, get banner() { return created.find((c) => c.id === 'sw-update'); }, setObs: () => obs, obsFn: () => obs, reloads: () => reloads,
    opts: { loc: { hostname: 'x.github.io', search: '' }, nav, doc, reload: () => { reloads++; }, timers: { setTimeout() {} }, observe: (b, f) => { obs = f; } } };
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

// ---------- обработчики sw.js в node:vm ----------
import vm from 'node:vm';
const ORIGIN = 'https://x.github.io';
const SC = ORIGIN + '/guitar-space/';

function loadSw({ version = 'v1', files = {}, existing = [], net = {} } = {}) {
  const stores = new Map(existing.map((n) => [n, new Map()]));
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
    if (url.endsWith('precache.json')) return new Response(JSON.stringify({ version, files: Object.keys(files) }));
    const path = url.replace(SC, '');
    if (path in net) return net[path];
    if (path in files) return files[path] === 404 ? new Response('no', { status: 404 }) : new Response(files[path]);
    return new Response('net:' + url);
  };
  const handlers = {};
  const self = {
    registration: { scope: SC }, location: { origin: ORIGIN },
    addEventListener: (t, f) => { handlers[t] = f; },
    clients: { claim: async () => {} }, skipWaiting() {},
  };
  const src = readFileSync(SW, 'utf8').replace("const VERSION = '__VERSION__';", `const VERSION = '${version}';`);
  const sandbox = {
    self, caches, fetch: fetchStub, URL, Response, Request, Headers, console,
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
  return { stores, run, doFetch, netCalls };
}

test('sw install: 404 -> reject, чужого кэша не остаётся', async () => {
  const w = loadSw({ files: { 'index.html': 'i', 'js/a.js': 404 } });
  await assert.rejects(w.run('install'));
  assert.equal(w.stores.has('akkordiy-v1'), false);
});
test('sw install: успех кладёт все файлы', async () => {
  const w = loadSw({ files: { 'index.html': 'i', 'js/a.js': 'a' } });
  await w.run('install');
  assert.deepEqual([...w.stores.get('akkordiy-v1').keys()].sort(), [SC + 'index.html', SC + 'js/a.js']);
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
