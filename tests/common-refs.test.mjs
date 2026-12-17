// Страховка от пропавших реплик: каждая ссылка common.<путь> в коде есть в common.json; озвучка common-реплик не отстаёт от текста.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { voiceLines } from '../app/js/core/lesson.js';

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const walk = (d, out = []) => { for (const f of readdirSync(d)) { const p = `${d}/${f}`; if (statSync(p).isDirectory()) walk(p, out); else if (f.endsWith('.js')) out.push(p); } return out; };

// Динамические обращения common[expr] не проверяются: путь известен только во время работы.
test('каждая ссылка common.<путь> (и псевдоним const X = …common.<путь>) в app/js есть в common.json', () => {
  const bad = [];
  for (const f of walk('app/js')) {
    const src = readFileSync(f, 'utf8');
    const aliases = new Map();
    for (const m of src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:app\.content\.|app\.)?common((?:\.\w+)*)\s*;/g)) if (m[1] !== 'common') aliases.set(m[1], m[2].split('.').slice(1)); // «const c = app.content.common;» — корневой псевдоним: base пустой
    const refs = [];
    for (const m of src.matchAll(/\bcommon((?:\??\.\w+)+)/g)) refs.push(m[1].replace(/\?\./g, '.').split('.').slice(1));
    for (const [name, base] of aliases) for (const m of src.matchAll(new RegExp(`(?<![\\w.])${name}((?:\\.\\w+)+)`, 'g'))) refs.push([...base, ...m[1].split('.').slice(1)]);
    for (const r of refs) {
      if (r[0] === 'json') continue; // «common.json» в комментариях и строках — имя файла
      // идём по пути, пока он есть; пропуск ключа на объекте-разделе (не реплика, не массив) — пропавшая реплика
      let o = common, k = 0;
      for (; k < r.length && o && typeof o === 'object' && r[k] in o; k++) o = o[r[k]];
      if (k < r.length && o && typeof o === 'object' && !Array.isArray(o) && !('text' in o)) bad.push(`${f}: common.${r.join('.')}`);
    }
  }
  assert.deepEqual([...new Set(bad)], []);
});

// Реплики, которые ещё ждут озвучки (gen_voice): после озвучки убрать из списка.
const PENDING = new Set(['C-ear-major', 'C-ear-minor', 'C-fuel-meteors', 'C-fuel-rhythm', 'C-fuel-chord', 'C-news-part', 'C-news-decor', 'C-news-drums', 'C-news-violin', 'C-news-bass', 'C-news-keys', 'C-cabin-play', 'C-cabin-feed', 'C-cabin-feed-done', 'C-cabin-wash', 'C-cabin-wash-done', 'C-cabin-sleep', 'C-cabin-sleep-done', 'C-ship-engine', 'C-ship-practice', 'C-ship-stage', 'C-ship-cabin', 'C-ship-lost', 'C-fuel-intro', 'C-fuel-more', 'C-fuel-full', 'C-fuel-melt', 'C-fuel-echo', 'C-fuel-song', 'C-rhythm-listen', 'C-rhythm-clap', 'C-rhythm-tap', 'C-rhythm-string', 'C-rhythm-again', 'C-rhythm-good', 'C-meteor-fell', 'C-meteor-done', 'C-sing-good', 'C-chord-shape', 'C-chord-strings', 'C-chord-strum', 'C-chord-change', 'C-chord-press', 'C-chord-good', 'C-cue-listen', 'C-cue-clap', 'C-cue-tap', 'C-cue-sing', 'C-cue-guitar', 'C-hall-intro', 'C-hall-locked', 'C-hall-kid', 'C-hall-dad', 'C-hall-up', 'C-hall-more', 'C-hall-duel', 'C-hall-turn-kid', 'C-hall-turn-dad', 'C-hall-win-kid', 'C-hall-win-dad', 'C-hall-draw']); // id новых реплик, ещё не озвученных gen_voice
test('озвучка common.json: у каждой реплики есть mp3 и совпадающий хеш, либо она в списке ожидающих', () => {
  const dir = 'app/audio/voice';
  assert.ok(existsSync(`${dir}/manifest.json`), 'manifest.json озвучки на месте'); // без него проверка молча проходила бы
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'));
  const hash = (s) => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 10);
  const stale = [];
  for (const l of voiceLines(common)) {
    if (PENDING.has(l.id)) continue;
    if (manifest[l.id] !== hash(l.tts ?? l.text) || !existsSync(`${dir}/${l.id}.mp3`)) stale.push(l.id);
  }
  assert.deepEqual(stale, []);
});
