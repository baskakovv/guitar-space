// Песенник: урок «по кусочкам» и выбор уровня по знакомым нотам.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPiecesLesson, piecesLevel } from '../app/js/songbook/pieces.js';

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8'));
const OPEN = new Set(['1-0', '2-0', '3-0', '4-0', '5-0', '6-0']);
const bar = (sf) => [{ sf, d: 2 }];
const song = {
  id: 'custom:0123456789', title: 'Песенка', meter: [2, 4], key: '', tempo: { green: 60, yellow: 60, red: 80 },
  bars: { green: [bar('1-0'), bar('2-0'), bar('3-0'), bar('1-0'), bar('2-0')], yellow: [bar('1-0'), bar('2-1'), bar('3-0'), bar('1-0'), bar('2-0')], red: [bar('1-0'), bar('2-1'), bar('3-0'), bar('1-0'), bar('2-0')] },
  accompaniment: { melody: 'yellow', melodyShift: 12, bass: false, pad: [] }, extra: [],
};

test('piecesLevel: 🟢, пока не все ноты 🟡 знакомы; 🟡 — когда знакомы', () => {
  assert.equal(piecesLevel(song, OPEN), 'green');
  assert.equal(piecesLevel(song, new Set([...OPEN, '2-1'])), 'yellow');
});
test('buildPiecesLesson: 5 тактов → say, «Смотри», кусочки [0,1] [2,3] [4,4], «Вместе», выступление', () => {
  const r = buildPiecesLesson(song, 'green', common);
  assert.equal(r.lessonId, 'B-0123456789');
  assert.equal(r.back, 'songs');
  assert.equal(r.inline.id, 'B-0123456789');
  const st = r.inline.steps;
  assert.equal(st.length, 7);
  assert.equal(st[0].type, 'say');
  assert.equal(st[0].id, common.songbook.intro.id);
  assert.deepEqual(st[0].show, { kind: 'title', text: 'Песенка' });
  assert.equal(st[1].listenOnly, true);
  assert.deepEqual(st.slice(2, 5).map((s) => [s.bars, s.practice]), [[[0, 1], 'wait'], [[2, 3], 'wait'], [[4, 4], 'wait']]);
  assert.ok(!st[5].perform && !st[5].bars && !st[5].listenOnly);
  assert.equal(st[6].perform, true);
  for (const s of st.slice(1)) {
    assert.equal(s.type, 'song');
    assert.equal(s.songData, song);
    assert.equal(s.song, song.id);
    assert.equal(s.level, 'green');
    assert.ok(s.prompt?.id && s.prompt?.text);
  }
});
test('common.songbook: все реплики на месте', () => {
  for (const k of ['intro', 'watch', 'piece', 'together', 'perform', 'shelf', 'fresh']) assert.ok(common.songbook?.[k]?.id && common.songbook[k].text, k);
});
