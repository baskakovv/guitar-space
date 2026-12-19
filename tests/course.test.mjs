// Курс «Пропавший оркестр»: четыре планеты, 38 уроков. Проверяет устройство уроков, а не слова.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { loadSong, timeline } from '../app/js/core/song.js';
import { estimateSeconds, voiceLines } from '../app/js/core/lesson.js';
import { musiciansOf } from '../app/js/core/band.js';

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const planets = read('app/content/planets.json'), terms = read('app/content/terms.json');
const COURSE = [['ritmus', 'R', 9, 'drums'], ['notia', 'N', 10, 'violin'], ['pesennaya', 'P', 9, 'bass'], ['kristallia', 'C', 10, 'keys']];
const ids = COURSE.flatMap(([, l, n]) => Array.from({ length: n }, (_, i) => `${l}${i + 1}`));
const lesson = Object.fromEntries(ids.filter((id) => existsSync(`app/content/lessons/${id}.json`)).map((id) => [id, read(`app/content/lessons/${id}.json`)]));
const all = ids.map((id) => lesson[id]).filter(Boolean);
const cache = new Map(), song = (id) => cache.get(id) ?? cache.set(id, loadSong(read(`app/content/songs/${id}.json`))).get(id);
const songs = new Map(); for (const l of all) for (const s of l.steps) if (s.type === 'song') songs.set(s.song, song(s.song));
const early = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', ...Array.from({ length: 10 }, (_, i) => `Z${i + 1}`)].map((id) => read(`app/content/lessons/${id}.json`));
const tokens = (s) => [s.pattern ?? '', ...(s.patterns ?? [])].join(' ').split(' ');

test('планеты курса: порядок, музыканты, фоны, кепки', () => {
  assert.deepEqual(planets.planets.slice(2).map((p) => [p.id, p.musician, p.lessons]), COURSE.map(([id, l, n, m]) => [id, m, Array.from({ length: n }, (_, i) => `${l}${i + 1}`)]));
  assert.deepEqual(planets.order.slice(planets.order.indexOf('Z10') + 1), ids); // после Космодрома и Зимней (в Зимней 11 уроков: Z11 стоит после Z3)
  for (const p of planets.planets.slice(2)) { assert.ok(existsSync(`app/${p.bg}`), p.bg); assert.ok(existsSync(`app/assets/caps/${p.reward.id}.webp`), p.reward.id); }
  const done = Object.fromEntries([...planets.order].map((id) => [id, { stars: 3 }])); assert.deepEqual(musiciansOf({ done }, planets).sort(), ['bass', 'drums', 'keys', 'violin']);
});
test('каждый урок: сюжет в начале, настройка струн, не больше двух говорящих шагов подряд, каждый третий–пятый — игра', () => {
  assert.equal(all.length, 38);
  let last = 0;
  ids.forEach((id, i) => {
    const l = lesson[id]; assert.equal(l.steps[0].type, 'story', id); assert.ok(l.steps.some((s) => s.type === 'checkStrings'), id); assert.ok(l.dad?.length > 40, `${id}: подсказка папе`);
    let run = 0; for (const s of l.steps) { run = ['say', 'story', 'finish'].includes(s.type) ? run + 1 : 0; if (s.type !== 'finish') assert.ok(run <= 2, `${id}: ${run} говорящих подряд`); }
    for (const s of l.steps.filter((x) => x.type === 'story')) assert.ok(s.frames.reduce((a, f) => a + f.text.length, 0) <= 330, `${id}: новости длиннее 20 с`);
    if (l.kind === 'game') { assert.ok(i - last <= 5, `${id}: игры редко`); last = i; }
  });
});
test('больше половины урока — гитара, и в каждом уроке есть песня', () => {
  const guitar = (s) => ['song', 'melt', 'meteors', 'chord', 'play'].includes(s.type) || (s.type === 'rhythm' && s.ways.includes('string')) || (s.type === 'echo' && s.input === 'string');
  for (const l of all) {
    const whole = estimateSeconds(l, songs), own = estimateSeconds({ steps: l.steps.filter(guitar) }, songs);
    assert.ok(l.steps.some((s) => s.type === 'song'), `${l.id}: нет песни`); assert.ok(own / whole >= 0.5, `${l.id}: гитары ${Math.round((own / whole) * 100)} %`);
    assert.ok(whole <= 780, `${l.id}: ${Math.round(whole)} с`); const chars = voiceLines(l).reduce((a, x) => a + x.text.length, 0); assert.ok(chars <= 1900, `${l.id}: ${chars} знаков речи`);
  }
});
test('новое сначала показывают: длительности, ноты, аккорды', () => {
  const shown = new Set(['1-0', '2-0', '3-0', '4-0', '5-0', '6-0']), chords = new Set(), seen = new Set(['ta']);
  for (const l of early) for (const s of l.steps) { for (const m of s.show?.marks ?? []) shown.add(m.sf); for (const t of s.targets ?? []) if (typeof t === 'string') shown.add(t); }
  for (const l of all) for (const [i, s] of l.steps.entries()) {
    const at = `${l.id}, шаг ${i + 1}`;
    if (s.show?.kind === 'train') for (const t of s.show.pattern.split(' ')) seen.add(t);
    for (const m of s.show?.marks ?? []) shown.add(m.sf);
    if (s.type === 'rhythm' || s.type === 'echo') for (const t of tokens(s)) assert.ok(!t || seen.has(t), `${at}: ${t} ещё не объясняли`);
    for (const sf of s.type === 'melt' || s.type === 'meteors' ? s.targets : s.type === 'sing' ? s.notes : []) assert.ok(shown.has(sf), `${at}: нота ${sf}`);
    if (s.type === 'chord') for (const c of s.chords) { if (s.parts.includes('strings')) chords.add(c); assert.ok(chords.has(c), `${at}: аккорд ${c}`); }
    if (s.type !== 'song') continue;
    const sg = song(s.song); assert.ok(!s.bars || s.bars[1] < (sg.form?.length ?? sg.bars[s.level].length), `${at}: такты`);
    for (const e of timeline(sg, s.level, { bars: s.bars }).events) { const list = [].concat(e.sf ?? e.sfs); if (list.length === 1) assert.ok(shown.has(list[0]), `${at}: нота ${list[0]} в песне ${s.song}`); }
  }
  const eighth = all.findIndex((l) => l.steps.some((s) => s.show?.pattern?.includes('ti-ti')));
  for (const l of all.slice(0, eighth)) for (const s of l.steps) if (s.type === 'song') assert.ok(timeline(song(s.song), s.level, { bars: s.bars }).events.every((e) => e.durBeats >= 1), `${l.id}: восьмые до объяснения`);
});
test('сюжет: музыкант встречает на своей планете, Тишина добреет, в финале все вместе', () => {
  const who = (l) => new Set(l.steps.filter((s) => s.type === 'story').flatMap((s) => s.frames.map((f) => f.who)));
  for (const [, l, n, m] of COURSE) { assert.ok(who(lesson[`${l}1`]).has(m)); const last = lesson[`${l}${n}`]; assert.ok(who(last).has(m)); assert.ok(last.steps.some((s) => s.type === 'song' && s.concert && s.guests?.includes(m)), `${last.id}: концерт с гостем`); }
  for (const x of ['drums', 'violin', 'bass', 'keys', 'hush', 'akk']) assert.ok(who(lesson.C10).has(x), x);
});
test('слова мультфильма не используются', () => {
  for (const l of all) for (const x of voiceLines(l)) assert.ok(!/бременск|трубадур|принцесс|ничего на свете/i.test(x.text), x.id);
});
test('новые слова словаря объясняются на этих планетах', () => assert.ok(terms.filter((t) => /^[RNPC]\d/.test(t.introducedAt)).length >= 14));

test('концерт с оркестром начинается почти в полном темпе, а не на нижней ступени', () => {
  for (const L of Object.values(lesson)) for (const s of L.steps.filter((x) => x.type === 'song' && x.concert)) {
    assert.ok(Array.isArray(s.ladder) && s.ladder[0] >= s.tempo * 0.8 && s.ladder.at(-1) === s.tempo, `${L.id} ${s.song}: лесенка ${s.ladder} при темпе ${s.tempo}`);
  }
});
