import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shouldRegister } from '../app/js/core/sw-register.js';

const APP = fileURLToPath(new URL('../app/', import.meta.url));
const TOOL = fileURLToPath(new URL('../tools/build_precache.py', import.meta.url));
const tmpDir = mkdtempSync(join(tmpdir(), 'pc-'));
after(() => rmSync(tmpDir, { recursive: true, force: true }));
const out = join(tmpDir, 'precache.json');
execFileSync('python3', [TOOL, '--out', out]);
const pc = JSON.parse(readFileSync(out, 'utf8'));
const set = new Set(pc.files);
const json = (p) => JSON.parse(readFileSync(APP + p, 'utf8'));

function paths(o, acc = []) {
  if (typeof o === 'string') { if (/^[\w./-]+\.(webp|png|jpe?g|svg|gif|mp3|ogg|wav|mp4|webm|json|js|css)$/i.test(o) && !o.startsWith('http')) acc.push(o); }
  else if (o && typeof o === 'object') Object.values(o).forEach((v) => paths(v, acc));
  return acc;
}

test('precache: version и список', () => {
  assert.match(pc.version, /^[0-9a-f]{10}$/);
  for (const f of pc.files) assert.ok(existsSync(APP + f), `нет файла ${f}`);
  for (const f of ['index.html', 'manifest.webmanifest', 'js/main.js', 'css/main.css', 'sw-lib.js']) assert.ok(set.has(f), f);
});

test('precache: исключения', () => {
  for (const f of pc.files) {
    assert.ok(!/^(mic-test|dev)\//.test(f), f);
    assert.ok(!/(^|\/)_[^/]*\.json$/.test(f), f);
    assert.ok(f !== 'precache.json' && f !== 'sw.js', f);
  }
});

test('precache: всё, на что ссылается контент, есть в списке и на диске', () => {
  const planets = json('content/planets.json');
  const expected = new Set();
  const srcs = [planets, json('content/common.json'), json('content/terms.json')];
  for (const id of planets.order) {
    expected.add(`content/lessons/${id}.json`);
    srcs.push(json(`content/lessons/${id}.json`));
  }
  for (const f of readdirSync(APP + 'content/songs')) { expected.add('content/songs/' + f); srcs.push(json('content/songs/' + f)); }
  for (const s of srcs) paths(s).forEach((p) => expected.add(p));
  const voice = json('audio/voice/manifest.json');
  expected.add('audio/voice/manifest.json');
  for (const id of Object.keys(voice)) expected.add(`audio/voice/${id}.mp3`);
  for (const f of readdirSync(APP + 'assets/akkordiy')) expected.add('assets/akkordiy/' + f);
  for (const f of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) expected.add('assets/icons/' + f);
  assert.ok(expected.size > 100, 'ожидаемый набор подозрительно мал');
  for (const p of expected) {
    assert.ok(existsSync(APP + p), `ссылка на несуществующий файл: ${p}`);
    assert.ok(set.has(p), `не в precache: ${p}`);
  }
});

test('precache: ворклеты и скрипты покрыты', () => {
  for (const f of readdirSync(APP + 'worklets')) assert.ok(set.has('worklets/' + f), f);
});

test('manifest: поля', () => {
  const m = json('manifest.webmanifest');
  assert.equal(m.name, 'Аккордий: гитара в космосе');
  assert.equal(m.short_name, 'Аккордий');
  assert.equal(m.start_url, './'); assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone'); assert.equal(m.orientation, 'landscape');
  assert.equal(m.background_color, '#0b1030');
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(existsSync(APP + i.src), i.src);
});

test('sw-register: shouldRegister', () => {
  const L = (hostname, search = '') => ({ hostname, search });
  assert.equal(shouldRegister(L('localhost')), false);
  assert.equal(shouldRegister(L('127.0.0.1')), false);
  assert.equal(shouldRegister(L('[::1]')), false);
  assert.equal(shouldRegister(L('localhost', '?dev=1&sw=1')), true);
  assert.equal(shouldRegister(L('baskakovv.github.io')), true);
});

test('precache: entries {url, sha} совпадают со списком files', () => {
  assert.equal(pc.entries.length, pc.files.length);
  pc.entries.forEach((e, i) => { assert.equal(e.url, pc.files[i]); assert.match(e.sha, /^[0-9a-f]{16}$/); });
});
