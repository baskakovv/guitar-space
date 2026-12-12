# «Аккордий» MVP (Космодром + Зимняя планета): план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PWA-тренажёр, в котором Фёдор сам проходит 16 уроков (К.1–К.6, З.1–З.10) с голосом Аккордия, проверкой игры через микрофон, мини-играми и «Ёлочкой» 🟢 к новогоднему концерту.

**Architecture:** Одна HTML-страница без сборки (ES-модули) в `app/`, URL никогда не меняется (экраны сменяются в DOM). Вся логика, которую можно проверить без браузера (ноты, высота тона, ритм, оценка, прогресс, схема уроков, логика шагов), лежит в чистых модулях `app/js/core/` и `app/js/steps/*-logic.js` и тестируется `node --test`. Тонкие DOM/Web Audio модули проверяются руками в Chrome (dev-режим `?dev=1` с фальшивым микрофоном на клавишах 1–6). Уроки и песни — JSON в `app/content/`, голос — mp3, сгенерированные заранее скриптом.

**Tech Stack:** Vanilla JS (ES2022 modules), SVG, Web Audio API (AudioContext, AnalyserNode, MediaRecorder), Service Worker, localStorage + IndexedDB; Node 26 `node:test` для тестов; Python 3.9 + Pillow для инструментов; ElevenLabs REST API.

**Spec:** `docs/app-spec.md` (решения о приложении) + `docs/course-program.md` (содержание уроков К.1–К.6, З.1–З.10, Песенник: «Позывные Аккордия», «В лесу родилась ёлочка», «Jingle Bells»).

**Сроки:** сегодня 12.12.2026 (сб). Веха M1 (задачи 1–9 + К.1–К.2) — к 14.12, Фёдор начинает К.1. M2 (10, 13) — к 16.12. M3 (11, 12, 14) — к 19.12. M4 (15, 16) — к 20.12, деплой и проверка на планшете.

## Global Constraints

> **Решение 12.12 (папа):** пальцы называются по-русски, без прозвищ. Правая рука: p — большой, i — указательный, m — средний, a — безымянный. Левая рука: 1 — указательный, 2 — средний, 3 — безымянный, 4 — мизинец. Прозвища «Указка/Средняк/Колечко/Малыш» ниже по тексту плана устарели; при реализации берите русские названия.


- Без сборщиков и npm-зависимостей в рантайме: только файлы из `app/`, загружаемые браузером как есть. В корне `package.json` только `{"type":"module","scripts":{"test":"node --test tests/"}}`.
- Все пути в приложении относительные (сайт живёт в подкаталоге `/guitar-space/`).
- URL страницы не меняется после загрузки (ни hash, ни pushState): так разрешение на микрофон не сбрасывается.
- `getUserMedia` вызывается один раз за сессию, по жесту пользователя, с `{audio:{echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:1}}`. Эхо гасит собственный AEC (Task 7b): весь звук приложения идёт через `app.audio.master`, это опорный сигнал AEC; ничего не подключается к `destination` в обход шины.
- Микрофон никогда не блокирует урок: у каждого шага с прослушиванием есть кнопка «Получилось ✓»; при `state !== 'ok'` шаг сразу показывает её и подпись «Микрофон выключен — нажми, когда сыграешь».
- Цвета нот: `C #ff4d4d, D #ff9f1c, E #ffd60a, F #3ddc84, G #4cc9f0, A #3a6df0, B #9b5de5`; сольфеджио `до ре ми фа соль ля си`.
- Открытые струны: 1 = E4 (MIDI 64), 2 = B3 (59), 3 = G3 (55), 4 = D3 (50), 5 = A2 (45), 6 = E2 (40). Струны рисуются 1-я сверху, 6-я снизу.
- Темпы по умолчанию: green 60, yellow 70, red 80 (четверти в минуту).
- Звёзды за урок только 1, 2 или 3 (ноль не бывает); копилка дней хранит уникальные даты `YYYY-MM-DD` и никогда не уменьшается.
- Оркестр не звучит в MIDI-диапазоне партии ребёнка ±1 полутон, пока идёт проверка микрофоном.
- Кнопки не меньше 72 px по высоте, текст реплики в пузыре не меньше 28 px, на кнопке не больше 3 слов + иконка. Раскладка работает при 1280×800 и 1024×600 (только альбомная; в книжной — заставка «Поверни планшет»).
- Реплики Аккордия: по-русски, тёплые, с юмором и космическими метафорами, одна реплика ≤ 220 символов (лучше ≤ 140), не больше 3 реплик подряд без действия Фёдора, имя «Фёдор» не чаще 3 раз за урок. Маму называть только «мама», брата — «Ванюша».
- Ключ ElevenLabs читается только из `.env` (`ELEVENLABS_API_KEY`), никогда не печатается и не коммитится.
- Каждый коммит заканчивается строкой `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Перед `git push` проверка на личные данные: `git grep -n -i -f .private-words -- app docs tools tests` ничего не находит (`.private-words` — локальный список слов, в git не попадает; если файла нет — спросить пользователя).

## Review Focus

1. **Микрофон запрещён/недоступен/занят** → каждый шаг всё равно проходится кнопкой «Получилось ✓», урок не зависает. Тест: `play-logic` `confirm()` завершает шаг (задача 10); ручная проверка с отказом в разрешении (задача 7).
2. **Микрофон слышит само приложение** (голос Аккордия, оркестр, метроном) → это не засчитывается как игра Фёдора. Тест: `orchestra()` не выдаёт ноты в диапазоне партии ребёнка ±1 (задача 3); микрофон приглушается, пока звучит голос (задача 7, `mute`).
3. **Урок прерван** (свернули приложение, планшет уснул) или **пройден повторно** → при возврате предлагается продолжить с того же шага; повтор не удваивает день в копилке и не уменьшает звёзды. Тесты в `progress.test.mjs` (задача 4).
4. **Нет интернета** после первого открытия → всё, кроме видео, работает; шаг видео показывает «Нужен интернет» и пропускается. Тест: precache покрывает все файлы, на которые ссылаются уроки (задача 16); логика `video` (задача 9).
5. **Фёдор молчит или отвлёкся** → через 20 с Аккордий мягко подсказывает и показывает «Дальше»; никаких бесконечных ожиданий. Тест: `play-logic.tick()` возвращает `'idle'` (задача 10).

---

## Структура файлов

```
package.json                       # только type=module и скрипт test
tests/                             # node --test, *.test.mjs
  fixtures/                        # маленькие уроки/песни для тестов
app/
  index.html  manifest.webmanifest  sw.js  precache.json
  css/main.css
  content/
    planets.json  common.json
    lessons/K1.json … K6.json, Z1.json … Z10.json
    songs/pozyvnye.json  elochka.json  jingle.json
  assets/akkordiy/*.webp  assets/crew/*.webp  assets/bg/*.webp  assets/icons/*.png
  audio/voice/<lineId>.mp3  audio/voice/manifest.json
  js/
    main.js                        # загрузка, экран «Нажми, чтобы взлететь», связывание сервисов
    core/   notes.js pitch.js onset.js match.js song.js judge.js lesson.js hash.js
    store/  progress.js album.js
    audio/  context.js synth.js scheduler.js voice.js mic.js fake-mic.js
    steps/  say.js checklist.js mistake.js video.js ear.js play.js tune.js echo.js pulse.js song.js melt.js record.js finish.js
            play-logic.js tune-logic.js ear-logic.js echo-logic.js melt-logic.js
    ui/     screens.js akkordiy.js home.js map.js lesson-player.js dad.js tuner.js album.js name-planet.js
    ui/visuals/ strings.js guitar.js hand.js lane.js
  dev/sound.html                   # ручная проверка синтеза и метронома
tools/ gen_voice.py  test_gen_voice.py  prep_backgrounds.py  build_precache.py  slice_sprites.py(есть)
docs/install-android.md            # инструкция для папы
```

`app/mic-test/` остаётся как есть (страница диагностики).

---

### Task 1: Каркас тестов и музыкальная теория (`notes.js`)

**Files:**
- Create: `package.json`, `app/js/core/notes.js`, `tests/notes.test.mjs`

**Interfaces:**
- Produces:
  - `NOTE_COLORS: {C,D,E,F,G,A,B: string}`, `SOLFEGE: {C:'до',D:'ре',E:'ми',F:'фа',G:'соль',A:'ля',B:'си'}`
  - `OPEN_STRINGS: Array<{string:1..6, midi:number, name:string}>` (по порядку 1…6)
  - `midiToFreq(midi:number): number`, `freqToMidi(freq:number): number` (дробное)
  - `midiToName(midi:int): {letter:'C'|…|'B', sharp:boolean, octave:number, latin:string /* 'C4','F#4' */, solfege:string, color:string}` (диезы для чёрных клавиш, цвет и сольфеджио по букве)
  - `parseSF(sf:string): {string:number, fret:number}` для вида `"2-3"`; `sfToMidi(sf:string): number`
  - `stringColor(string:number): string` = цвет ноты открытой струны

- [ ] **Step 1: Write the failing test** `tests/notes.test.mjs`

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { midiToFreq, freqToMidi, midiToName, sfToMidi, parseSF, OPEN_STRINGS, stringColor } from '../app/js/core/notes.js';
test('частоты', () => {
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(freqToMidi(82.41) - 40) < 0.01);
});
test('струна-лад', () => {
  assert.deepEqual(parseSF('2-3'), { string: 2, fret: 3 });
  assert.equal(sfToMidi('1-5'), 69); assert.equal(sfToMidi('3-2'), 57); assert.equal(sfToMidi('6-0'), 40);
  assert.deepEqual(OPEN_STRINGS.map(s => s.midi), [64, 59, 55, 50, 45, 40]);
});
test('имена и цвета', () => {
  assert.deepEqual(midiToName(60), { letter: 'C', sharp: false, octave: 4, latin: 'C4', solfege: 'до', color: '#ff4d4d' });
  assert.equal(midiToName(66).latin, 'F#4');
  assert.equal(stringColor(3), '#4cc9f0'); assert.equal(stringColor(1), '#ffd60a');
});
test('parseSF отвергает мусор', () => { assert.throws(() => parseSF('7-1')); assert.throws(() => parseSF('a')); });
```

- [ ] **Step 2: Run** `npm test` → FAIL (модуль не найден)
- [ ] **Step 3: Implement** `package.json` (см. Global Constraints) и `app/js/core/notes.js` по интерфейсу выше.
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `git add package.json app/js/core/notes.js tests/notes.test.mjs && git commit -m "Ядро: ноты, струны, цвета + тесты"`

---

### Task 2: Высота тона, атаки, сопоставление со струнами

**Files:**
- Create: `app/js/core/pitch.js`, `app/js/core/onset.js`, `app/js/core/match.js`, `tests/pitch.test.mjs`, `tests/match.test.mjs`
- Reference: `app/mic-test/index.html` (функция YIN там уже проверена на планшете — перенести без изменения параметров)

**Interfaces:**
- Consumes: `freqToMidi`, `midiToFreq`, `OPEN_STRINGS` из Task 1
- Produces:
  - `detectPitch(buf:Float32Array, sampleRate:number, opts?:{minFreq=60,maxFreq=1200,threshold=0.12}): {freq:number, clarity:number} | null`
  - `rms(buf:Float32Array): number`
  - `createOnsetDetector(opts?:{ratio=1.8, minRms=0.01, refractoryMs=120}): (rms:number, tMs:number) => boolean` — базовый уровень = экспоненциальное среднее rms (α=0.05), атака: `rms > minRms && rms > base*ratio` и прошло ≥ `refractoryMs` с прошлой атаки
  - `matchOpenString(freq:number, toleranceCents=70): {string:number, cents:number} | null` — только точная октава
  - `judgeExpected(freq:number, expectedMidis:number[], opts?:{toleranceCents=60, allowOctave=false}): {ok:boolean, nearestMidi:number, cents:number}`

- [ ] **Step 1: Write the failing tests**

`tests/pitch.test.mjs`: генератор `pluck(freq, sr=48000, n=4096)` = сумма 6 гармоник с амплитудами `1/k` и затуханием `exp(-t*3)`, плюс 1% белого шума.
```js
for (const f of [82.41, 110, 146.83, 196, 246.94, 329.63, 392, 440]) test(`YIN ${f}`, () => {
  const r = detectPitch(pluck(f), 48000);
  assert.ok(r && Math.abs(1200 * Math.log2(r.freq / f)) < 10, JSON.stringify(r));
});
test('тишина → null', () => assert.equal(detectPitch(new Float32Array(4096), 48000), null));
test('белый шум → null или clarity < 0.85', () => { const r = detectPitch(noise(4096), 48000); assert.ok(!r || r.clarity < 0.85); });
test('одна атака', () => { const d = createOnsetDetector(); const series = [...Array(10).fill(0.002), 0.08, 0.06, 0.05, 0.04, 0.03];
  assert.equal(series.filter((v, i) => d(v, i * 25)).length, 1); });
test('две атаки через 300 мс, но не через 80 мс', () => { /* 0.08 в t=250 и t=550 → 2; 0.08 в t=250 и t=330 → 1 */ });
test('ровный гул не даёт серии атак', () => { const d = createOnsetDetector(); let n = 0; for (let i = 0; i < 200; i++) n += d(0.05, i * 25); assert.ok(n <= 1); });
```
`tests/match.test.mjs`:
```js
assert.equal(matchOpenString(82.41).string, 6); assert.equal(matchOpenString(329.63).string, 1);
assert.equal(matchOpenString(100), null);
assert.equal(judgeExpected(329.63, [64]).ok, true);
assert.equal(judgeExpected(659.26, [64]).ok, false);
assert.equal(judgeExpected(659.26, [64], { allowOctave: true }).ok, true);
assert.equal(judgeExpected(196, [55, 64]).nearestMidi, 55);
```
- [ ] **Step 2: Run** `npm test` → FAIL
- [ ] **Step 3: Implement** три модуля (YIN перенести из `app/mic-test/index.html`).
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `"Ядро: YIN, атаки, сопоставление со струнами"`

---

### Task 3: Модель песен, оркестр, оценка игры + JSON трёх песен

**Files:**
- Create: `app/js/core/song.js`, `app/js/core/judge.js`, `app/content/songs/pozyvnye.json`, `app/content/songs/elochka.json`, `app/content/songs/jingle.json`, `tests/song.test.mjs`, `tests/judge.test.mjs`

**Формат песни (JSON):**
```json
{ "id": "elochka", "title": "В лесу родилась ёлочка", "meter": [2, 4], "key": "C",
  "tempo": { "green": 60, "yellow": 70, "red": 80 },
  "bars": { "green": [[{"sf":"3-0","d":0.5}], [{"sf":"1-0","d":0.5}, …], …], "yellow": […], "red": […] },
  "pickup": true,
  "form": [0,1,2,3,4,5,6,7,8,5,6,7,9],
  "chords": [null,"C","C","Am","G7","Dm","C","C","C","C"],
  "accompaniment": { "melody": "red", "melodyShift": 12, "bass": true, "pad": [] },
  "reference": "G3 E4 E4 D4 E4 C4 G3 G3 G3 E4 E4 D4 A4 G4 G4 A3 A3 F4 F4 E4 D4 C4 G3 E4 E4 D4 E4 C4 G4 C4" }
```
Нота: `{"sf": "1-0" | ["6-0","3-0","2-0","1-0"], "d": доли (четверть = 1), "f"?: палец левой руки, "lyric"?: слог}`; пауза: `{"rest": true, "d": 1}`. `bars[level][i]` — такт с индексом `i`; `form` — порядок тактов при исполнении (повторы и концы): массив (общий для всех уровней) или объект `{green:[…], yellow:[…], red:[…]}`, если число тактов у уровней разное; без `form` такты идут подряд. `chords` необязателен (массив по индексам тактов). Для «Ёлочки»: индекс 0 — затакт (0,5 доли), 1–7 — такты, 8 — конец 1, 9 — конец 2. `reference` — последовательность нот уровня red по индексам 0…9 подряд (без повторов `form`).

Данные песен — из Песенника (`docs/course-program.md`, раздел 2): «Позывные» 🟢 4 такта + 🟡 такты 5–6 (уровень red = 🟡 + финальный «ёжик» Em `["6-0","3-0","2-0","1-0"]`); «Ёлочка» 🟢🟡🔴 по трём таблицам (ноты 🔴 сверены с нотной записью 12.12.2026); «Jingle Bells» 🟢 и 🟡 (red = yellow). Аккомпанемент «Позывных»: `{"melody": null, "bass": false, "pad": [76, 83]}`; «Jingle Bells»: `{"melody":"yellow","melodyShift":12,"bass":true,"pad":[]}`, аккорд C во всех тактах.

**Interfaces:**
- Consumes: `sfToMidi`, `judgeExpected` (Tasks 1–2)
- Produces:
  - `loadSong(json): Song` — проверяет: сумма долей каждого такта = `meter[0]` (кроме индекса 0 при `pickup`), все `sf` разбираются; иначе `throw new Error('Песня <id>, уровень <level>, такт <i>: …')`
  - `syllable(d:number): 'ти'|'та'|'та·'|'та-а'|'та-а-а'|'та-а-а-а'` для 0.5/1/1.5/2/3/4
  - `timeline(song, level, opts?:{tempo?, countInBars=1, bars?:[from,to]}): {events: Array<{beat, durBeats, midis:number[], sf:string[], bar:number, formIdx:number}>, totalBeats:number, beatsPerBar:number, countInBeats:number}` — счёт-вступление = `countInBars × meter[0]` долей; затакт заканчивается ровно на начале первого полного такта; `bars` — диапазон индексов `form` включительно
  - `orchestra(song, level, opts?): Array<{beat, durBeats, midi, voice:'melody'|'bass'|'pad'|'click', accent:boolean}>` — клики на каждую долю (акцент на первой), мелодия = партия `accompaniment.melody` со сдвигом `melodyShift` **только на уровне green** (на yellow/red мелодию играет сам Фёдор, оркестр её не дублирует), бас = основной тон аккорда такта в октаве MIDI 36–47 на первую долю, pad — длинные ноты на весь такт
  - `kidRange(song, level): [minMidi, maxMidi]`
  - `judgeSong(events, onsets:Array<{tMs:number, freq:number|null}>, opts:{msPerBeat, startMs, windowMs=180, latencyMs=0, toleranceCents=60}): {results:Array<'hit'|'wrong'|'miss'>, accuracy:number, stars:1|2|3}` — каждой ноте сопоставляется ближайшая неиспользованная атака в окне `±windowMs` от `startMs + beat*msPerBeat + latencyMs`; высота совпала с одной из `midis` (точная октава) → hit, иначе wrong; `accuracy = (hits + 0.5·wrong)/n`; stars: ≥0.85 → 3, ≥0.6 → 2, иначе 1

- [ ] **Step 1: Write the failing tests** `tests/song.test.mjs`:
```js
const el = loadSong(JSON.parse(readFileSync('app/content/songs/elochka.json')));
test('эталон Ёлочки (нотная запись Викисклада, до мажор)', () => {
  const red = el.bars.red.flat().filter(n => !n.rest).map(n => midiToName(sfToMidi(n.sf)).latin).join(' ');
  assert.equal(red, el.reference);
});
test('🟢 Ёлочки только 1-0 и 3-0 и совпадает с red по ритму', () => {
  for (let i = 0; i < 10; i++) assert.deepEqual(el.bars.green[i].map(n => n.d), el.bars.red[i].map(n => n.d));
  assert.ok(el.bars.green.flat().every(n => n.rest || ['1-0', '3-0'].includes(n.sf)));
});
test('🟢: «в» там, где red ≥ E4, «н» там, где ниже', () => { /* попарно: sfToMidi(red) >= 64 ⇔ green.sf === '1-0' */ });
test('затакт и счёт', () => { const t = timeline(el, 'green'); assert.equal(t.countInBeats, 2); assert.equal(t.events[0].beat, 1.5); assert.equal(t.events[1].beat, 2); });
test('длина формы Ёлочки', () => { const t = timeline(el, 'green'); assert.equal(t.totalBeats, 2 + 0.5 + 2 * 12); });
test('битый такт → ошибка с номером', () => { assert.throws(() => loadSong(badFixture), /такт 1/); });
for (const id of ['pozyvnye', 'elochka', 'jingle']) for (const lv of ['green', 'yellow', 'red'])
  test(`оркестр не лезет в партию ребёнка: ${id} ${lv}`, () => {
    const s = loadSong(read(id)); const [lo, hi] = kidRange(s, lv);
    assert.ok(orchestra(s, lv).filter(e => e.voice !== 'click').every(e => e.midi < lo - 1 || e.midi > hi + 1));
  });
test('слоги', () => { assert.equal(syllable(0.5), 'ти'); assert.equal(syllable(1.5), 'та·'); assert.equal(syllable(4), 'та-а-а-а'); });
```
`tests/judge.test.mjs`: события на долях 0,1,2,3 (E4), msPerBeat 1000, startMs 0:
```js
// атаки ровно вовремя с верной высотой → 4 hit, accuracy 1, stars 3
// атака на +150 мс → hit; на +250 мс → miss
// верное время, частота G3 → wrong; 2 hit + 2 wrong → accuracy 0.75, stars 2
// пустой список атак → все miss, stars 1 (ноль звёзд не бывает)
// одна атака не засчитывается двум нотам
// latencyMs 100: атака на +100 считается точной
```
- [ ] **Step 2: Run** `npm test` → FAIL
- [ ] **Step 3: Implement** `song.js`, `judge.js` и три JSON-файла песен.
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `"Песни: модель, оркестр, оценка; Позывные, Ёлочка, Jingle Bells"`

---

### Task 4: Прогресс и копилка дней

**Files:**
- Create: `app/js/store/progress.js`, `tests/progress.test.mjs`

**Interfaces:**
- Produces (все функции чистые и возвращают новый объект, кроме `load`/`save`):
  - `State = {schemaVersion:1, done:{[lessonId]:{stars:1|2|3, first:string, last:string, times:number}}, days:string[], xp:number, planetNames:{[planetId]:{name:string, color:string}}, rewards:string[], current:null|{lessonId:string, step:number}, settings:{unlockAll:boolean, latencyMs:number, voiceVolume:number}}`
  - `emptyState(): State` (settings: `unlockAll:false, latencyMs:0, voiceVolume:1`)
  - `completeLesson(s, lessonId, stars, dateISO): State` — дата добавляется в `days` один раз; первое прохождение даёт `xp += stars*10`; повтор даёт `xp += max(0, stars - old.stars)*10`, `stars = max(old, new)`, `times++`, `last = dateISO`; `current` очищается
  - `isUnlocked(s, lessonId, order:string[]): boolean` — первый в `order` открыт всегда; иначе открыт, если пройден предыдущий или `settings.unlockAll`
  - `nextLesson(s, order): string|null` — первый непройденный
  - `setCurrent(s, lessonId, step): State`
  - `planetDone(s, planet:{lessons:string[]}): boolean`
  - `akkordiyLevel(xp): {level:number, into:number, need:100}` — уровень = `1 + floor(xp/100)`
  - `serialize(s): string`; `parse(json:string): State` — неизвестная/отсутствующая `schemaVersion` → `throw new Error('Это не файл прогресса Аккордия')`; недостающие поля дополняются значениями из `emptyState()`
  - `load(storage = globalThis.localStorage): State`, `save(s, storage)` — ключ `'akkordiy:progress'`; битые данные в хранилище → `emptyState()` (старое значение сохраняется под `'akkordiy:progress:broken'`)

- [ ] **Step 1: Write the failing test** `tests/progress.test.mjs` (хранилище — объект-заглушка с `getItem/setItem`):
```js
const order = ['K1', 'K2', 'K3'];
test('копилка: два урока в один день = один день', () => {
  let s = completeLesson(emptyState(), 'K1', 3, '2026-12-14'); s = completeLesson(s, 'K2', 2, '2026-12-14');
  assert.deepEqual(s.days, ['2026-12-14']); assert.equal(s.xp, 50);
});
test('повтор не уменьшает звёзды и даёт xp только за улучшение', () => {
  let s = completeLesson(emptyState(), 'K1', 2, '2026-12-14'); s = completeLesson(s, 'K1', 1, '2026-12-15');
  assert.equal(s.done.K1.stars, 2); assert.equal(s.xp, 20); assert.equal(s.done.K1.times, 2); assert.equal(s.days.length, 2);
  s = completeLesson(s, 'K1', 3, '2026-12-16'); assert.equal(s.xp, 30);
});
test('порядок и папин ключ', () => {
  const s = emptyState(); assert.ok(isUnlocked(s, 'K1', order)); assert.ok(!isUnlocked(s, 'K2', order));
  assert.ok(isUnlocked({ ...s, settings: { ...s.settings, unlockAll: true } }, 'K3', order));
  assert.equal(nextLesson(completeLesson(s, 'K1', 1, '2026-12-14'), order), 'K2');
});
test('прерванный урок продолжается и очищается после завершения', () => {
  let s = setCurrent(emptyState(), 'K2', 5); assert.deepEqual(s.current, { lessonId: 'K2', step: 5 });
  s = completeLesson(s, 'K2', 3, '2026-12-14'); assert.equal(s.current, null);
});
test('экспорт/импорт', () => { const s = completeLesson(emptyState(), 'K1', 3, '2026-12-14'); assert.deepEqual(parse(serialize(s)), s);
  assert.throws(() => parse('{"foo":1}'), /не файл прогресса/); });
test('битое хранилище не роняет приложение', () => { const st = fakeStorage({ 'akkordiy:progress': '{oops' }); assert.deepEqual(load(st), emptyState()); assert.equal(st.getItem('akkordiy:progress:broken'), '{oops'); });
test('уровень', () => assert.deepEqual(akkordiyLevel(250), { level: 3, into: 50, need: 100 }));
```
- [ ] **Step 2: Run** `npm test` → FAIL
- [ ] **Step 3: Implement** `progress.js`.
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `"Прогресс: копилка дней, звёзды, порядок, экспорт"`

---

### Task 5: Схема уроков, оценка длительности, планеты, общие реплики

**Files:**
- Create: `app/js/core/lesson.js`, `app/js/core/hash.js`, `app/content/planets.json`, `app/content/common.json`, `tests/lesson.test.mjs`, `tests/content.test.mjs`, `tests/fixtures/lesson-ok.json`, `tests/fixtures/lesson-bad.json`

**Формат урока (JSON):**
```json
{ "id": "K1", "planet": "kosmodrom", "title": "Знакомство с кораблём", "kind": "new",
  "dad": "Что делает папа в этом уроке (из колонки «Папе» программы)",
  "steps": [
    { "type": "say", "id": "K1-01", "block": "ritual", "text": "Привет, Фёдор! …", "pose": "wave", "show": { "kind": "sprite", "src": "crew/boy_wave" } },
    { "type": "play", "block": "warmup", "prompt": { "id": "K1-05", "text": "…" }, "targets": [6], "count": 8, "finger": "p", "dad": "подсказка папе к шагу" },
    { "type": "finish", "block": "final" } ] }
```
Реплика (line) — любой объект с полями `id` и `text` (и необязательным `tts` — текст для синтеза с ударениями). `id` реплик урока начинается с `<lessonId>-`, уникален во всём контенте.

**Шаги и обязательные поля** (у всех: `type`, `block` ∈ `ritual|warmup|new|game|song|final` в неубывающем порядке; необязательно `dad`):

| type | поля |
|---|---|
| `say` | `id`, `text`, `pose?` ∈ `wave|explain|guitar|celebrate|think|oops`, `show?` (см. ниже) |
| `checklist` | `prompt`(line), `items: [{icon, label}]` (1–6, label ≤ 3 слова) |
| `mistake` | `prompt`(line: Аккордий ошибается), `show?`, `options: [{label, icon?, correct:boolean}]` (ровно один верный), `explain`(line) |
| `video` | `platform` ∈ `rutube|youtube`, `videoId`, `title`, `seconds`, `startSec?` |
| `ear` | `game` ∈ `high-low|up-down|which-string|same-different`, `strings: int[]`, `rounds`, `prompt`(line) |
| `play` | `prompt`(line), `targets: int[]` (порядок струн), `count` (повторов последовательности), `finger` ∈ `p|i|m|a|im|ima`, `tempo?` |
| `tune` | `prompt`(line), `strings: int[]` |
| `echo` | `prompt`(line), `patterns: string[]` (токены `ta ti-ti ta-a sh`), `input` ∈ `clap|string`, `string?`, `tempo` |
| `pulse` | `prompt`(line), `beats`, `tempo`, `action` ∈ `step|clap|tap` |
| `song` | `prompt`(line), `song`, `level` ∈ `green|yellow|red`, `repeats`, `bars?: [from,to]` (индексы `form`), `tempo?`, `listenOnly?: boolean` |
| `melt` | `prompt`(line), `targets: string[]` (sf), `rounds`, `label` ∈ `string|note|color` |
| `record` | `prompt`(line), `title`, `seconds` |
| `finish` | — (последний шаг урока, ровно один) |

`show`: `{kind:'sprite', src}` | `{kind:'guitar', highlight?: 'head'|'pegs'|'neck'|'frets'|'body'|'soundhole'|'bridge'|'strings'}` | `{kind:'strings', highlight?: int[], labels: 'numbers'|'names'|'animals'|'none'}` | `{kind:'hand', hand:'right'|'left', map?: {p:int[], i:int, m:int, a:int}}` | `{kind:'note', sf}`.

`planets.json`: `{"order":["K1",…,"K6","Z1",…,"Z10"], "planets":[{"id":"kosmodrom","title":"Космодром","bg":"assets/bg/cosmodrome.webp","lessons":["K1",…,"K6"],"reward":{"xp":50,"id":"cap-red","label":"Красная кепка"}}, {"id":"zima","title":"Зимняя планета","bg":"assets/bg/winter.webp","lessons":["Z1",…,"Z10"],"reward":{"xp":100,"id":"cap-snow","label":"Снежная кепка"}}]}`.

`common.json`: группы реплик для игр (id с префиксом `C-`): `praise` (8), `almost` (5), `retry` (4), `idle` (3), `micOff` (1), `wrongString` (6 шт., по одной на струну: «Это была N-я струна. Нам нужна другая!»), `stringNames` (6: «Первая струна, ми, комарик» …), `guitarParts` (8 частей), `ear` (`high`, `low`, `up`, `down`, `same`, `different`), `finish` (3), `lessonStart` (3), `planetDone` (2), `levelUp` (2), `meltDone` (2), `tuned` (2), `tuneUp`, `tuneDown`.

**Interfaces:**
- Consumes: `loadSong` (Task 3) — для проверки ссылок на песни в `content.test.mjs`
- Produces:
  - `STEP_TYPES: string[]`, `BLOCKS = ['ritual','warmup','new','game','song','final']`
  - `validateLesson(lesson, ctx?:{songs?:Set<string>, sprites?:Set<string>}): string[]` — пустой массив = валиден; сообщения по-русски с `id` шага. `id` урока: `/^[A-Z]\d+$/` (K1, Z10, T1 для фикстур)
  - `voiceLines(obj): Array<{id, text, tts?}>` — рекурсивно все объекты с `id` и `text`
  - `estimateSeconds(lesson, songs?:Map<string,Song>): number` — сумма: каждая реплика `len(text)/14`; `play` `targets.length*count*2.5`; `tune` 60; `ear` `rounds*7`; `echo` `patterns.length*10`; `pulse` `beats*60/tempo + 5`; `song` длительность `timeline`×`repeats` + 10; `melt` `rounds*6`; `checklist` `items*5`; `mistake` 15; `video` `seconds`; `record` `seconds + 10`; `finish` 15
  - `textHash(text:string): Promise<string>` в `hash.js` — первые 10 hex-символов SHA-1 от UTF-8 (через `globalThis.crypto.subtle`)

- [ ] **Step 1: Write the failing tests**

`tests/lesson.test.mjs`:
```js
test('хороший урок валиден', () => assert.deepEqual(validateLesson(ok), []));
test('плохой урок: все ошибки названы', () => { const e = validateLesson(bad).join('\n');
  for (const frag of ['неизвестный тип', 'блоки не по порядку', 'нет finish', 'id реплики', 'длиннее 220']) assert.match(e, new RegExp(frag)); });
test('реплики собираются из вложенных полей', () => assert.deepEqual(voiceLines(ok).map(l => l.id), ['T1-01', 'T1-02', 'T1-03']));
test('хеш совпадает с Python', async () => assert.equal(await textHash('Привет, Фёдор!'), '73e7885b7a'));
```
`tests/content.test.mjs` (контент проверяется целиком при каждом запуске; уроков пока может не быть):
```js
// для каждого файла app/content/lessons/*.json, кроме начинающихся с «_» (локальные dev-фикстуры): validateLesson(...) → [] (songs из app/content/songs, sprites из app/assets)
// урок есть в planets.order, и каждый id из order имеет файл, КРОМЕ ещё не написанных (список TODO_LESSONS в тесте, пустеет по мере задач 13–14)
// id реплик уникальны во всём контенте, включая common.json
// для уроков kind 'new' и 'review': 240 ≤ estimateSeconds ≤ 660
// (наличие шага mistake тестом не проверяется: он обязателен там, где в программе стоит ❗, — это проверяет ревью задач 13–14)
```
- [ ] **Step 2: Run** `npm test` → FAIL
- [ ] **Step 3: Implement** `lesson.js`, `hash.js`, фикстуры, `planets.json`, `common.json` (реплики — по стилю из Global Constraints).
- [ ] **Step 4: Run** `npm test` → PASS
- [ ] **Step 5: Commit** `"Уроки: схема, проверка контента, планеты, общие реплики"`

---

### Task 6: Звук: контекст, синтез, планировщик, голос

**Files:**
- Create: `app/js/audio/context.js`, `app/js/audio/synth.js`, `app/js/audio/scheduler.js`, `app/js/audio/voice.js`, `app/dev/sound.html`, `tests/scheduler.test.mjs`

**Interfaces:**
- Consumes: `midiToFreq` (Task 1), `textHash` (Task 5)
- Produces:
  - `getAudioContext(): AudioContext` (один на приложение), `unlockAudio(): Promise<void>` (вызывать в обработчике первого касания)
  - `createSynth(ctx) → {pluck(midi, when, {gain=0.6, dur=1.8}?), bell(midi, when, {gain=0.3, dur=0.7}?), click(when, accent=false), clap(when), chime(kind:'success'|'melt'|'oops'|'star', when?)}` — `pluck` = Karplus–Strong, буфер на каждую MIDI-ноту кэшируется
  - `beatTimes(startTime:number, tempo:number, beats:number[]): number[]` (чистая, для тестов)
  - `createTransport(ctx, {tempo}) → {start(items:Array<{beat:number, play:(when:number)=>void}>, leadSec=0.3): {startTime:number}, stop():void, beatToTime(beat):number, now():number}` — планировщик с упреждением (тик 25 мс, окно 0,1 с)
  - `createVoice({base:'audio/voice/', manifestUrl:'audio/voice/manifest.json'}) → {load():Promise<void>, say(line):Promise<void>, stop():void, onSpeaking(fn:(speaking:boolean)=>void):()=>void, setVolume(v)}` — играет `base + id + '.mp3'`, если `manifest[id] === await textHash(line.tts ?? line.text)`; иначе `speechSynthesis` (`lang:'ru-RU', rate:0.95`); `say` резолвится по окончании или `stop()`

- [ ] **Step 1: Write the failing test** `tests/scheduler.test.mjs`: `beatTimes(10, 60, [0, 1, 2.5])` → `[10, 11, 12.5]`; `beatTimes(0, 120, [4])` → `[2]`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** четыре модуля и `app/dev/sound.html` (кнопки: 6 открытых струн `pluck`, метроном 60 на 8 долей, «Ёлочка» green: `orchestra()` + партия ребёнка `pluck` через `createTransport`, проверка голоса `say({id:'test',text:'Привет, Фёдор! Я Аккордий.'})`).
- [ ] **Step 4: Run** `npm test` → PASS; вручную: `python3 -m http.server 8000 -d app`, открыть `http://localhost:8000/dev/sound.html` в Chrome — струны звучат как гитара (не писк), метроном ровный, «Ёлочка» узнаётся, голос говорит по-русски.
- [ ] **Step 5: Commit** `"Звук: синтез гитары, метроном, планировщик, голос"`

---

### Task 7: Микрофон и фальшивый микрофон для разработки

**Files:**
- Create: `app/js/audio/mic.js`, `app/js/audio/fake-mic.js`, `tests/fake-mic.test.mjs`

**Interfaces:**
- Consumes: `detectPitch`, `rms`, `createOnsetDetector` (Task 2), `freqToMidi` (Task 1)
- Produces (одинаковый интерфейс `Mic` у обоих):
  - `createMic(ctx) → Mic`, `createFakeMic() → Mic & {emitString(n:number), emitClap(), emitFreq(freq:number)}`
  - `Mic = {start(): Promise<'ok'|'denied'|'unavailable'>, state: 'off'|'ok'|'denied'|'unavailable', on(type:'note'|'onset'|'level', fn): () => void, mute(): void, unmute(): void, muted: boolean}`
  - события: `note {freq, midi, cents, clarity, rms, tMs}` (каждые ~30 мс при `clarity > 0.85` и `rms > 0.008`); `onset {tMs, freq:number|null, rms}` — испускается после атаки, когда высота устоялась (2 кадра подряд в пределах 30 центов) или через 150 мс с `freq:null`; `level {rms}`
  - пока `muted`, события `note`/`onset` не испускаются
  - `tMs` — `performance.now()`; анализ: `AnalyserNode`, `fftSize 4096`, цикл `setInterval(…, 30)`
  - `main.js` (Task 8) связывает: `voice.onSpeaking(s => s ? mic.mute() : setTimeout(() => mic.unmute(), 250))`
  - dev-режим `?dev=1`: используется `createFakeMic()`, клавиши `1`–`6` → `emitString(n)`, пробел → `emitClap()`

- [ ] **Step 1: Write the failing test** `tests/fake-mic.test.mjs`: `emitString(6)` даёт ровно одно `onset` с `freq ≈ 82.41` и `note` с `midi 40`; после `mute()` событий нет; `unmute()` возвращает; отписка через возвращённую функцию работает; `start()` → `'ok'`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** `mic.js`, `fake-mic.js`.
- [ ] **Step 4: Run** `npm test` → PASS. Вручную: временная кнопка в `dev/sound.html` «Слушать» выводит последние события; открытые струны гитары распознаются; при отказе в разрешении `start()` возвращает `'denied'` без исключения.
- [ ] **Step 5: Commit** `"Микрофон: события нот и атак, приглушение, фальшивый микрофон"`

---

### Task 7b: Подавление эха — микрофон слышит только гитару (добавлено 12.12)

Решение папы: обратную связь решить сразу и качественно. Микрофон не должен слышать Аккордия, оркестр и мелодию, которую ведёт приложение. Нужно, чтобы можно было играть **вместе** с приложением (оно ведёт мелодию, Фёдор играет) и **сам** (Фёдор ведёт мелодию, приложение аккомпанирует). Браузерный AEC не используем: на Android он переключает режим «звонок» и портит гитару. Микрофон остаётся сырым (`echoCancellation:false`), эхо гасим сами, потому что знаем каждый звук, который выводим.

**Files:**
- Create: `app/js/core/aec.js` (чистое ядро, без Web Audio), `app/js/core/delay-est.js`, `app/js/audio/playlog.js`, `app/worklets/aec-processor.js`, `app/js/ui/soundcheck.js` (экран `soundcheck`), `app/dev/aec.html`, `tests/aec.test.mjs`, `tests/playlog.test.mjs`, `tests/fixtures/aec-signals.mjs` (синтетика)
- Modify: `app/js/audio/context.js` (мастер-шина), `app/js/audio/synth.js` (в шину, не в `destination`; запись в playlog), `app/js/audio/voice.js` (mp3 через Web Audio в шину), `app/js/audio/mic.js` (анализ остатка + гейт эха), `app/js/core/onset.js` при необходимости, `app/js/main.js` (регистрация экрана), `app/js/store/progress.js` (`settings.aec`, `settings.headphones`)

**Interfaces:**
- Produces:
  - `app.audio.master`: GainNode, через который идёт **весь** звук приложения. Он подключён к `destination` и ко входу 1 AEC.
  - `app.audio.playlog`: `note(freq, tStartSec, durSec)`, `activeAt(tSec, delaySec) → [{freq}]`. Пишет туда synth.
  - `createAec({sampleRate, blockSize=512, partitions, maxDelayMs=400}) → {process(mic, ref) → {out, echo}, state:{delayMs, erleDb, doubleTalk}}`, где `out`, `echo` и входы — Float32Array одной длины.
  - `estimateDelay(ref, mic, sampleRate, maxDelayMs) → {delayMs, confidence}` (GCC-PHAT).
  - `createMic(ctx, deps)`. Если передан `deps.reference` (AudioNode), микрофон идёт через `AudioWorkletNode('aec')` (вход 0 — микрофон, вход 1 — опора). Выход 0 — остаток, его анализирует прежний конвейер YIN и атак. Выход 1 — оценка эха, по ней работает гейт. События (`onset`, `note`, `level`) не меняются.
  - Экран `soundcheck`. Результат сохраняется в `settings.aec = {delayMs, erleDb, falseEvents, heard, ok, at}`.
- Consumes: `renderPluck` и `synth`, `scheduler`, `mic.js`/`onset.js`/`pitch.js` (Task 1, 6, 7).

**Алгоритм (требования, детали на усмотрение исполнителя):**
1. **Задержка.** Оценивается GCC-PHAT по опоре и микрофону в диапазоне 0–400 мс. Оценка повторяется, пока опора активна, и сглаживается. Опора задерживается на найденную задержку минус небольшой запас. Тяжёлая работа распределяется по квантам или считается на прореженном сигнале, чтобы `process()` не вызывал щелчков.
2. **Адаптивный фильтр.** Блочный частотный NLMS с разбиением (PBFDAF/MDF, overlap-save, градиент с ограничением). Хвост не меньше 120 мс. Шаг нормируется по сглаженной мощности опоры в каждом бине. Адаптация замирает при «двойном разговоре», когда ребёнок играет одновременно с эхом: фильтр не должен разучиваться на гитаре.
3. **Гейт.** Атака или нота принимается, только если энергия остатка в окне атаки выше оценки остаточного эха минимум на 9 дБ. Отдельно отбрасывается событие, высота которого (±40 центов) совпадает с нотой из `playlog`, звучащей в этот момент с учётом задержки, если остаток не выше оценки эха на 12 дБ и больше.
4. **Резервный голос.** У speechSynthesis (резерв, когда нет mp3) нет опоры, поэтому для него остаётся прежний гейт «пока говорит Аккордий».
5. **«Наушники».** `settings.headphones = true` отключает AEC и гейты: звук не попадает в микрофон.

**Правило звучания «вместе»:** если приложение ведёт мелодию в регистре ребёнка, оно играет её на октаву выше и колокольчиком. Правило оркестра «не в регистре ребёнка» для 🟢 сохраняется. Это третий слой защиты поверх AEC и playlog.

- [ ] **Step 1: Write failing tests.** Используются синтетические сигналы из `tests/fixtures/aec-signals.mjs`:
  - речеподобный сигнал: импульсы 120–220 Гц с плавающей высотой через формантный фильтр, паузы;
  - оркестр: `renderPluck` и колокольчик;
  - «комната»: задержка плюс затухающий шумовой хвост 60–150 мс, усиление 0,5–1;
  - шум −60 дБ.

  Тесты:
  - `delay: estimates 0/37/120/250 ms within ±2 ms`;
  - `aec: ERLE ≥ 20 dB after 2 s on speech+orchestra echo`;
  - `aec: double-talk — pluck E4 (330 Hz) at −6 dB under echo is detected (onset+pitch ±30 c), ERLE stays ≥ 15 dB 0.5 s after`;
  - `aec: echo only 10 s (voice + orchestra incl. E4, G3) → 0 accepted onsets`;
  - `aec: unison — app bell E5 + child E4 → only E4 accepted`;
  - `aec: delay jump 120→160 ms re-converges (ERLE ≥ 15 dB) within 2 s`;
  - `aec: speed — 10 s of 48 kHz processed in < 1.5 s in Node`;
  - `playlog: activeAt respects delay and duration`.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** ядро, ворклет, шину, голос через Web Audio, `mic.js`, playlog, экран проверки звука.
  - Экран проверки длится около 8 с: Аккордий говорит фразу, звучит отрывок оркестра, измеряются задержка, ERLE и ложные события.
  - Затем «Сыграй первую струну пять раз, пока я играю» (цель 5/5).
  - Итог показывается крупно: «Эхо подавлено на N дБ ✓ / ложных: 0 ✓ / твои ноты: 5 из 5 ✓». При плохом итоге — советы: тише, динамиком от гитары, наушники.
- [ ] **Step 4: Run** `npm test` → PASS. Ручная проверка — `dev/aec.html`: офлайн-сценарии и графики ERLE без вывода звука. На настоящем планшете проверку звука запускает папа.
- [ ] **Step 5: Commit** `"Подавление эха: свой AEC в AudioWorklet, мастер-шина, журнал нот, проверка звука"`

---

### Task 8: Оболочка приложения, экраны, фоны, папина панель

**Files:**
- Create: `app/index.html` (заменить заглушку), `app/css/main.css`, `app/js/main.js`, `app/js/ui/screens.js`, `app/js/ui/akkordiy.js`, `app/js/ui/home.js`, `app/js/ui/map.js`, `app/js/ui/dad.js`, `app/js/ui/name-planet.js`, `tools/prep_backgrounds.py`, `app/assets/bg/*.webp`
- Source art: `art/world/bg_v1_cockpit.png`, `bg_v1_cosmodrome.png`, `bg_v1_winter.png`, `bg_v1_map.png` (последние два появятся в `art/world/` до начала задачи)

**Interfaces:**
- Consumes: progress (Task 4), lesson/planets (Task 5), audio + voice (Task 6), mic (Task 7)
- Produces:
  - `tools/prep_backgrounds.py <src.png> <dst.webp> [--width 1600]` — WebP quality 82
  - `showScreen(name:'home'|'map'|'lesson'|'tuner'|'album'|'dad'|'name-planet', params?): Promise<void>` в `screens.js`; экраны регистрируются `registerScreen(name, {mount(el, params, app), unmount?()})`
  - объект `app` (создаётся в `main.js`, передаётся всем экранам и шагам): `{progress:{get():State, update(fn:(s)=>State):void}, content:{planets, common, lesson(id):Promise<Lesson>, song(id):Promise<Song>}, audio:{ctx, synth}, voice, mic, akkordiy, dev:boolean, today():string}`; `update` сразу вызывает `save()`
  - `createAkkordiy(el) → {pose(name), say(line):Promise<void> /* пузырь + voice.say */, hide()}`
- Экраны:
  - **Старт:** фон кабины, Аккордий машет, кнопка «🚀 Взлетаем!» → `unlockAudio()`, `mic.start()`, `voice.load()`, затем `home`. Если `progress.current` не пуст — на `home` большая кнопка «Продолжить полёт».
  - **home (кабина):** Аккордий (поза wave), плашка уровня Аккордия и копилки дней (⭐ × число дней), полочка наград (кепки из `rewards`; пока нет картинок — эмодзи 🧢 с цветной подписью), кнопки «🚀 Полёт дня» (`nextLesson`), «🗺 Карта», «🎸 Тюнер», «📼 Альбом», маленькая «👨 Папа».
  - **map:** фон карты, планеты по `planets.json` (название из `planetNames` или рабочее), уроки-звёздочки (пройден — золотая со звёздами, открыт — светится, закрыт — замок; пройденные и открытые запускаются касанием, закрытый — Аккордий говорит «Сначала пролетим предыдущие»), неоткрытые планеты сезона — силуэты «?».
  - **dad:** вход — задача на умножение (7×8, 6×9, 8×7 — случайная), затем: переключатель «Открыть все уроки», подсказки «Для папы» к следующему уроку, «Сохранить прогресс в файл» (скачать `akkordiy-progress-YYYY-MM-DD.json`), «Загрузить из файла», громкость голоса, задержка микрофона (мс, 0–300).
  - **name-planet:** после последнего урока планеты: Аккордий просит придумать имя, поле ввода (печатает папа) + 6 цветных кружков, кнопка «Готово» → `planetNames`, награда `reward` (xp и `rewards.push(id)`), `chime('star')`.
- [ ] **Step 1: Implement** всё перечисленное; фоны конвертировать скриптом.
- [ ] **Step 2: Manual check** (`python3 -m http.server 8000 -d app`, Playwright или Chrome): `http://localhost:8000/?dev=1` — скриншоты 1280×800 и 1024×600 для экранов старт, home, map, dad; кнопки ≥ 72 px; в консоли нет ошибок; «Сохранить прогресс в файл» → «Загрузить» восстанавливает состояние.
- [ ] **Step 3: Run** `npm test` → PASS (ничего не сломано)
- [ ] **Step 4: Commit** `"Оболочка: кабина, карта, папина панель, имя планеты"`

---

### Task 9: Плеер урока, визуализации и простые шаги

**Files:**
- Create: `app/js/ui/lesson-player.js`, `app/js/ui/visuals/strings.js`, `app/js/ui/visuals/guitar.js`, `app/js/ui/visuals/hand.js`, `app/js/steps/say.js`, `checklist.js`, `mistake.js`, `video.js`, `finish.js`, `tests/fixtures/` (урок-демо `T1.json` со всеми простыми типами)

**Interfaces:**
- Consumes: `app` (Task 8), `validateLesson`, `voiceLines` (Task 5), `completeLesson`, `setCurrent`, `planetDone` (Task 4)
- Produces:
  - каждый модуль шага: `export async function run(stage:HTMLElement, step, app, ui): Promise<{score:number|null}>`, где `ui = {showDadTip(text), setNext(label?):Promise<void> /* показывает «Дальше ▶» и ждёт нажатия */, idleHint():Promise<void>}`; `score` от 0 до 1 или `null` (шаг не оценивается)
  - `playLesson(lessonId, {fromStep=0}?, app): Promise<{stars:1|2|3}>` — верхняя полоска блоков (иконки 🛸 разминка 🔧 новое ✨ игра 🎲 песня 🎵 финал ⭐), кнопки «◀ Назад» и «🔁 Ещё раз» для текущего шага, «👨 Папе» показывает `lesson.dad` и `step.dad`; перед каждым шагом `setCurrent`; звёзды урока = по среднему `score` оценённых шагов (≥0.85 → 3, ≥0.6 → 2, иначе 1; нет оценённых → 3); затем `completeLesson`; если уровень `akkordiyLevel` вырос — Аккордий в позе celebrate говорит реплику из `common.levelUp`; если `planetDone` — экран `name-planet`
  - `renderStrings(el, {highlight?:int[], labels, pulse?:int}) → {flash(string, 'hit'|'wrong'), setHighlight(int[])}` — SVG, 1-я струна сверху, толщина 1→6 растёт, цвет `stringColor`, значки «комарик»…«медведь» при `labels:'animals'`
  - `renderGuitar(el, {highlight?, labels:boolean, onPart?(part)}) → {highlight(part)}` — гитара целиком, части кликабельны; по клику Аккордий называет часть (`common.guitarParts`)
  - `renderHand(el, {hand, map?})` — правая рука: пальцы p/i/m/a подписаны и окрашены, линии к своим струнам по `map`; левая — номера 1–4 («Указка, Средняк, Колечко, Малыш»)
  - шаги: **say** (поза, пузырь, `show`, «Дальше» после реплики); **checklist** (большие карточки, нажал → галочка + `chime('success')`, все отмечены → дальше); **mistake** (Аккордий говорит `prompt` с ошибкой, большая кнопка «❗ Стоп, ошибка!», затем выбор из `options`, верный → `chime('success')` + `explain`, неверный → «Хм, давай ещё подумаем» и повтор; `score` 1 с первой попытки, иначе 0.5); **video** (`navigator.onLine === false` → карточка «Нужен интернет» и сразу «Дальше»; иначе iframe `https://rutube.ru/play/embed/<id>` или `https://www.youtube-nocookie.com/embed/<id>?start=<startSec>`, кнопка «Дальше» всегда видна; `score null`); **finish** (звезда летит в копилку, «Что понравилось?» — 3 эмодзи, реплика из `common.finish`)
- [ ] **Step 1: Implement** плеер, визуализации, 5 шагов и `T1.json`; в dev-режиме плеер принимает `?dev=1&lesson=T1` (урок из `tests/fixtures` копируется в `app/content/lessons/_T1.json` только на время проверки, в git не попадает — добавить `app/content/lessons/_*.json` в `.gitignore`).
- [ ] **Step 2: Manual check:** `?dev=1&lesson=T1` проходит от начала до финиша кликами; при перезагрузке в середине кнопка «Продолжить полёт» возвращает на тот же шаг; режим без сети (DevTools → Offline) — шаг video показывает «Нужен интернет»; скриншоты 1280×800 и 1024×600.
- [ ] **Step 3: Run** `npm test` → PASS
- [ ] **Step 4: Commit** `"Плеер урока, струны/гитара/рука в SVG, простые шаги"`

---

### Task 9b: Пульт упражнения — гриф, табы, порядок, анимация приёма (добавлена 12.12 по запросу пользователя)

Центральный визуальный компонент: деревянный гриф с ладами и точками пальцев левой руки, подсветка струны «дёргать сейчас» с пальцем правой руки и «кочкой» апояндо; табулатура-дорожка на 6 рельсах (цифры ладов / «в»-«н» / сольфеджио, слоги ритма, счёт-вступление) — это `createLane` задачи 11; пульт упражнения (фишки порядка, счётчик-топливо, анимация «лягушки» и «пальчиков в кроватках», режимы «я-мы-ты»: demo / together / expect); новые `show` kinds `fretboard`, `tab`, `exercise`. Полное описание и интерфейсы: `docs/superpowers/plans/2026-12-12-task-9b-exercise-view.md`. Задачи 10–11 используют `createExerciseView`/`renderFretboard`/`createLane` вместо простых струн.

---
### Task 10: Шаги с микрофоном: play, tune, ear, echo, pulse + экран тюнера

**Files:**
- Create: `app/js/steps/play-logic.js`, `tune-logic.js`, `ear-logic.js`, `echo-logic.js`, `app/js/steps/play.js`, `tune.js`, `ear.js`, `echo.js`, `pulse.js`, `app/js/ui/tuner.js`, `tests/steps-logic.test.mjs`

**Interfaces:**
- Consumes: `matchOpenString` (Task 2), mic events (Task 7), synth/transport (Task 6), визуализации и `run`-контракт (Task 9)
- Produces:
  - `createPlayLogic({targets:int[], count:int, idleMs=20000}) → {feed({string:number|null, tMs}) → {kind:'hit'|'wrong'|'ignored', expected:number, got?:number, done:number, total:number}, tick(tMs) → 'idle'|null, confirm() → void, isDone():boolean, score():number|null}` — `total = targets.length*count`; ожидаемая струна идёт по кругу `targets`; `wrong` не двигает счётчик; `'idle'` один раз через `idleMs` после старта или последнего `hit`; `confirm()` завершает шаг, `score() = null`, если подтверждено вручную до половины, иначе `hits/(hits+wrong)` (не меньше 0.5)
  - `createTuneLogic({strings:int[], holdMs=1000, okCents=10}) → {current():number|null, feed({freq, tMs}) → {string:number, cents:number, state:'low'|'high'|'ok'|'other'}, skip():void, isDone():boolean}` — `cents` считаются от частоты текущей струны (по ближайшей октаве не переносить); `|cents| ≤ okCents` → `'ok'`, `|cents| > 250` → `'other'` (играют другую струну), иначе `'low'`/`'high'`; `ok` удерживается `holdMs` → переход к следующей струне
  - `makeEarRounds(game, strings:int[], rounds:int, rng=Math.random) → Array<{play:int[], answer:string, options:string[]}>` — `high-low`: одна струна, ответ `'high'` для струн 1–3, `'low'` для 4–6; `up-down`: две разные струны, ответ `'up'`, если вторая выше; `which-string`: ответ — номер струны строкой, варианты — все `strings`; `same-different`: две струны, равные с вероятностью ½; два одинаковых раунда подряд запрещены
  - `patternToBeats(pattern:string): {onsets:number[], totalBeats:number}` — `"ta ti-ti ta-a sh ta"` → onsets `[0,1,1.5,2,5]`, total 6 (`sh` — пауза в 1 долю)
  - `judgeEcho(expected:number[] /* доли */, onsetMs:number[], msPerBeat:number, tolerance=0.35): {ok:boolean, countOk:boolean, timingOk:boolean}` — выравнивание по первой атаке, каждая следующая в пределах `tolerance*msPerBeat`
  - `judgePulse(tapMs:number[], msPerBeat:number): {steady:boolean, meanErrMs:number}` — ошибка относительно сетки от первого касания; `steady` при `meanErrMs < 0.2*msPerBeat`
  - шаги: **play** (струны с подсветкой ожидаемой, крупный счётчик «5 из 8», `hit` → `flash` + `chime('success')` каждый 4-й раз реплика `praise`, `wrong` → `flash('wrong')` + реплика `wrongString[got]` не чаще раза в 5 с, `'idle'` → реплика `idle` и «Получилось ✓»; при `tempo` идёт метроном); **tune** (большая стрелка центов, цвет: зелёный ±10, жёлтый ±30, красный; «Подтяни ↑»/«Ослабь ↓», «Папа настроил ✓» = `skip`); **ear** (звук через `synth.pluck`, большие картинки-ответы: медведь/комарик, ⬆/⬇, цифры струн, «одинаково/разные»; ответ касанием, а в `which-string` можно и сыграть эту струну; `score` = доля верных); **echo** (Аккордий хлопает/играет образец с подпрыгивающими кружками; Фёдор повторяет хлопками (`onset`) или на струне, либо касаниями экрана; 2 попытки на образец; `score` = доля `ok`); **pulse** (большое сердце пульсирует с метрономом, Фёдор хлопает/топает/касается, оценка `judgePulse`)
  - экран **tuner** (из home): тот же вид, что шаг `tune`, без завершения, со всеми 6 струнами
- **Дополнение 12.12 (отзыв папы: «звук только в демо — нравится; растягивать упражнения; главное — объяснять, что нужно сделать»):**
  - шаг **play** строится на `createExerciseView` (задача 9b) и идёт в три этапа «я-мы-ты»: **Смотри** — Аккордий проигрывает один полный круг последовательности (`demo`, со звуком — единственный этап со звуком приложения); **Вместе** — подсветка идёт в медленном темпе (`tempo` шага или 50), только мягкий метроном, микрофон считает попадания, но не обязателен; **Сам** — подсветка ждёт ожидаемую струну, счётчик «N из M». Кнопка «👀 Покажи ещё» доступна всегда.
  - карточка **«Что делать»** всегда на экране: крупный текст `prompt` урока + 2–3 нумерованных шага приёма с картинками из `common.howTo[finger]` (например для `p`: «Большой палец на струну», «Толкни вниз», «Сядь на кочку»); эти реплики озвучены (id `C-howTo-…`), Аккордий проговаривает их в этапе «Смотри».
  - этапы «Смотри»/«Вместе» — только при **первом** в уроке `play` с тем же `finger` и `targets`; повторные подходы (второй подход R1 и т. п.) начинаются сразу с «Сам» (кнопка «👀 Покажи ещё» остаётся). «Вместе» — один круг (≥ 4 ноты) с бегущей подсветкой и пульсирующим сердцем; метроном 🥁 выключен по умолчанию (папа просил звук только в демо; щелчки к тому же мешают микрофону), включается кнопкой.
  - `estimateSeconds` для `play`: `targets.length*count*2.5 + (первое вхождение ? 15 : 0)`.
  - раскладка плеера: шаг может вызвать `ui.layout('wide')` — нижний ряд Аккордия сворачивается (Аккордий — маленький значок в углу, реплика — облачко-тост поверх сцены на время речи), сцена ≈ 1024×510 / 1280×710; после шага плеер возвращает `normal`. Шаги `play`, `song`, `echo`, `melt` используют `wide`.
- **Дополнение 12.12 (вопрос папы: «темп учитывается, чтобы можно было помедленнее?»): управление темпом.**
  - общий модуль `app/js/core/tempo.js`: `TEMPO_STEPS = [40, 50, 60, 70, 80, 90]`; `slower(t)`/`faster(t)` — соседняя ступень (не ниже 40, не выше 90); `baseTempo(step, song, level)` — `step.tempo` ?? по уровню 🟢60 🟡70 🔴80; `effectiveTempo(base, settings)` — с учётом папиной настройки `settings.tempoFactor` ∈ {0.8, 1} («Песни помедленнее»), округление к ближайшей ступени; `suggest(accuracy, tempo)` → `'slower'` при accuracy < 0.6 и tempo > 40, `'back'` при accuracy ≥ 0.85 и tempo < base, иначе `null`. Тесты в `tests/tempo.test.mjs`.
  - кнопки **🐢 Медленнее / 🐇 Быстрее** с крупной цифрой темпа и «сердечком»-метрономом — в шагах `song`, `play` (этап «Вместе»), `echo`, `pulse` и на экране «Мои песни»; между прогонами песни после `judgeSong`: если `suggest` = `'slower'`, Аккордий предлагает «Давай медленнее, как черепашка?» (кнопка уже подсвечена), если `'back'` — «Отлично! Попробуем в настоящем темпе?»; реплики — в `common.json` (`tempoSlower`, `tempoBack`, id `C-…`).
  - звёзды считаются по точности при любом темпе; в `progress.songs[id][level]` хранится и лучший темп (`tempo`), «Мои песни» показывает 🐢 50 / ⭐⭐⭐.
  - папина панель: переключатель «Песни помедленнее» (`settings.tempoFactor` 0.8/1; в `emptyState`/`normalize` по умолчанию 1).
- [ ] **Step 1: Write the failing tests** `tests/steps-logic.test.mjs`:
```js
test('play: лесенка 6-5-4-3 ×2', () => { const p = createPlayLogic({ targets: [6, 5, 4, 3], count: 2 });
  assert.equal(p.feed({ string: 6, tMs: 0 }).kind, 'hit'); assert.equal(p.feed({ string: 6, tMs: 500 }).kind, 'wrong');
  for (const s of [5, 4, 3, 6, 5, 4, 3]) p.feed({ string: s, tMs: 1000 }); assert.ok(p.isDone()); assert.equal(p.score(), 8 / 9); });
test('play: idle через 20 с и только один раз', () => { const p = createPlayLogic({ targets: [1], count: 4 });
  assert.equal(p.tick(19000), null); assert.equal(p.tick(20001), 'idle'); assert.equal(p.tick(25000), null); });
test('play: «Получилось ✓» без микрофона завершает шаг', () => { const p = createPlayLogic({ targets: [6], count: 8 }); p.confirm(); assert.ok(p.isDone()); assert.equal(p.score(), null); });
test('play: string null игнорируется', () => { const p = createPlayLogic({ targets: [6], count: 1 }); assert.equal(p.feed({ string: null, tMs: 0 }).kind, 'ignored'); });
test('tune: держим 1 с в зелёной зоне → следующая струна', () => { const t = createTuneLogic({ strings: [6, 5] });
  t.feed({ freq: 82.41, tMs: 0 }); t.feed({ freq: 82.5, tMs: 1100 }); assert.equal(t.current(), 5);
  assert.equal(t.feed({ freq: 104, tMs: 1200 }).state, 'low'); });
test('ear: детерминированно и без повторов подряд', () => { const r = makeEarRounds('high-low', [6, 1], 6, seeded(1));
  assert.equal(r.length, 6); assert.ok(r.every(x => (x.play[0] <= 3) === (x.answer === 'high')));
  for (let i = 1; i < r.length; i++) assert.notDeepEqual(r[i], r[i - 1]); });
test('echo: ритм', () => { assert.deepEqual(patternToBeats('ta ti-ti ta-a sh ta'), { onsets: [0, 1, 1.5, 2, 5], totalBeats: 6 });
  assert.equal(judgeEcho([0, 1, 2], [5000, 6100, 7050], 1000).ok, true);
  assert.equal(judgeEcho([0, 1, 2], [5000, 6500, 7000], 1000).timingOk, false);
  assert.equal(judgeEcho([0, 1, 2], [5000, 6000], 1000).countOk, false); });
test('pulse', () => assert.equal(judgePulse([0, 1010, 1990, 3020], 1000).steady, true));
```
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** логику, пять шагов и экран тюнера. Добавить в `tests/fixtures/T1.json` по одному шагу каждого типа.
- [ ] **Step 4: Run** `npm test` → PASS. Вручную в `?dev=1&lesson=T1`: клавиши 1–6 и пробел проходят все шаги; без dev на ноутбуке с настоящей гитарой (или открытыми струнами из `dev/sound.html` на другом устройстве) `play` засчитывает струны; при запрете микрофона все шаги проходятся кнопкой «Получилось ✓».
- [ ] **Step 5: Commit** `"Шаги с микрофоном: струны, тюнер, слух, эхо, пульс"`

---

### Task 9c: «Пальцы всегда на виду» — единый облик пальцев и легенда на экране (добавлено 12.12)

Решение папы: обозначения p i m a и 1–4 не надо запоминать. Они всегда видны на экране вместе с цветом и именем, как подсказки в обучающих приложениях.

**Единый облик пальца (одинаковый на всех экранах):**
- **Цвет по имени пальца, одинаковый на обеих руках.**
  - Указка — розовый: правая **i** и левая **1**.
  - Средняк — бирюзовый: **m** и **2**.
  - Колечко — сиреневый: **a** и **3**.
  - Малыш — свой тёплый цвет (песочный): только левая **4**.
  - Большой 🐸 — зелёный: только правая **p**.
  - Получается простое правило: «розовый — всегда Указка».
- **Форма различает руку.**
  - Правая рука — **кружок с буквой**.
  - Левая рука — **скруглённый квадрат с цифрой**.
  - Открытая струна **0** — пустой кружок «0».
- Цвета пальцев не совпадают с цветами струн и нот. Если оттенок близок, решает форма с подписью.
- Единый модуль `app/js/ui/visuals/finger-style.js`: `fingerStyle(key) → {hand:'right'|'left', label, name, color, shape, emoji?}`. Им пользуются:
  - `hand.js`, `fretboard.js` (метки левой руки), `exercise-view.js` (кружки порядка), `technique.js`;
  - викторина и «Шпаргалка» (Task 13b);
  - дорожка песни (Task 11).

**Легенда «Пальцы»** (`app/js/ui/visuals/finger-legend.js`):
- компактная полоска в углу экрана упражнения, песни и плеера: `[🐸 p Большой] [i Указка] [m Средняк] [a Колечко]`;
- если в шаге участвует левая рука, ниже добавляется ряд `[1 Указка] [2 Средняк] [3 Колечко] [4 Малыш]`;
- пальцы текущего шага яркие, остальные приглушены;
- палец, который играет сейчас, пульсирует;
- нажатие на легенду открывает объяснение (Task 13d `explain`);
- текст не меньше 22 px при 1024×600, легенда не перекрывает дорожку и кружки порядка;
- в папиной панели есть переключатель «Подсказка пальцев» (по умолчанию включён).

- [ ] Тесты:
  - `fingerStyle`: у i и 1 один цвет; у правой и левой руки разная форма;
  - каждый ключ p, i, m, a, 1–4, 0 описан.
- [ ] Реализация:
  - перевести `hand.js`, `fretboard.js`, `exercise-view.js` и `technique.js` на `finger-style.js`;
  - сделать легенду и вставить её в пульт упражнения;
  - тихие скриншоты 1280×800 и 1024×600.
- [ ] Commit `"Пальцы на виду: единый облик пальцев и легенда"`

**Дополнение к Task 11 (песни) — удобства для разучивания:**
- **Ждущий режим 🐾.** Дорожка останавливается на каждой ноте и ждёт, пока Фёдор сыграет нужную струну. Оркестр в этом режиме молчит. Так новую песню сначала проходят по шагам, потом в темпе.
- **Повтор кусочка 🔁.** Можно выбрать трудные такты, они крутятся по кругу в выбранном темпе 🐢/🐇.
- **Подсказка «рано / вовремя / поздно».** После каждой ноты появляется маленькая метка над дорожкой, без голоса.
- **Легенда пальцев** (Task 9c) видна и на экране песни.

---

### Task 11: Песня под оркестр и игра «Растопи лёд»

**Files:**
- Create: `app/js/steps/song.js`, `app/js/ui/visuals/lane.js`, `app/js/steps/melt-logic.js`, `app/js/steps/melt.js`, `tests/melt.test.mjs`

**Interfaces:**
- Consumes: `timeline`, `orchestra`, `judgeSong` (Task 3), transport/synth (Task 6), mic `onset` (Task 7), `run`-контракт (Task 9)
- Produces:
  - `createLane(el, {events, msPerBeat, labels:'vn'|'sf'|'notes'}) → {update(beatNow:number), mark(idx:number, result:'hit'|'wrong'|'miss')}` — дорожка: ноты плывут справа налево к линии «сейчас»; каждая нота — кружок цвета струны/ноты с подписью: для `'vn'` буквы «в»/«н» (1-я/3-я струна), для `'sf'` «1-0», для `'notes'` сольфеджио; длина кружка-«хвоста» = длительность; затакт и счёт показываются цифрами «1, 2»
  - шаг **song**: Аккордий говорит `prompt` → счёт-вступление (клики) → партия идёт по `timeline(song, level, {tempo, bars})`, оркестр по `orchestra()`; если `listenOnly` — партию ребёнка тоже играет `synth.pluck`, микрофон не слушает; иначе атаки микрофона копятся и сразу размечаются на дорожке; в конце `judgeSong` → звёзды крупно, реплика `praise`/`almost`; `repeats` прогонов, между ними «Ещё раз?» / «Дальше»; `score` = лучшая `accuracy`
  - `createMelt({targets:string[], rounds:int, rng=Math.random}) → {current():string /* sf */, feed(midi:number) → 'melt'|'wrong'|null, isDone():boolean, score():number}` — цели по кругу в случайном порядке без повтора подряд; `feed` получает округлённый MIDI (`Math.round(freqToMidi(freq))`) и сравнивает на точное равенство с `sfToMidi(current)`; `score = rounds/(rounds+wrong)`
  - шаг **melt**: льдина с надписью цели (`label`: номер струны, сольфеджио или цветное пятно ноты), верная нота → трещины, капли, `chime('melt')`, льдина тает; после всех раундов — ёлка оттаивает (анимация на фоне Зимней планеты) и реплика `meltDone`
- [ ] **Step 1: Write the failing test** `tests/melt.test.mjs`: 6 раундов по целям `['1-0','3-0']` с детерминированным rng: `feed(64)` при цели `1-0` → `'melt'`; `feed(55)` при цели `1-0` → `'wrong'`; после 6 `melt` `isDone()`; две одинаковые цели подряд не встречаются при `targets.length > 1`.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** дорожку, шаг песни и «Растопи лёд»; добавить в `T1.json` шаги `song` (elochka green, bars [0,2]) и `melt`.
- [ ] **Step 4: Run** `npm test` → PASS. Вручную: `?dev=1&lesson=T1` — «Ёлочка» green звучит в темпе 60, клавиши 1/3 в такт дают «hit» на дорожке; с настоящей гитарой (ноутбук) оркестр не засчитывается как игра, когда гитара молчит (все `miss`).
- [ ] **Step 5: Commit** `"Песня под оркестр с дорожкой нот, игра «Растопи лёд»"`

---

### Task 11b: «Мои песни» — репертуар (добавлена 12.12 по отзыву папы: «композиции разучивать в итоге»)

- Create: `app/js/ui/songs.js` (экран `songs`), кнопка «🎵 Мои песни» на home (вместо или рядом с «📼 Альбом» — раскладка ≤ 3 кнопок в ряду).
- Экран: карточки песен, которые уже встречались в пройденных уроках (по `song` шагам пройденных уроков; песни из непройденных — силуэт «?»); у каждой — уровни 🟢🟡🔴 (открыт уровень, если он был в пройденном уроке, или все — при `unlockAll`), кнопки «🎧 Послушать» (оркестр + партия, `listenOnly`) и «🎸 Играть» (шаг `song` без урока: дорожка-табы, оркестр, оценка, звёзды сохраняются как лучший результат песни `progress.songs[id][level] = {stars, best}`).
- Прогресс: `songs:{}` в `emptyState`/`normalize` (значения только `{stars:1..3, best:0..1}`), тест round-trip.
- Commit `"Мои песни: репертуар выученных композиций"`

---
### Task 12: Космический альбом (запись)

**Files:**
- Create: `app/js/store/album.js`, `app/js/steps/record.js`, `app/js/ui/album.js`

**Interfaces:**
- Consumes: `run`-контракт (Task 9), поток микрофона — `mic.stream` (добавить поле `stream: MediaStream|null` в `createMic`; у фальшивого микрофона `null`)
- Produces:
  - `album.add({blob, title, lessonId, dateISO, seconds}): Promise<number>`, `album.list(): Promise<Array<{id, title, lessonId, dateISO, seconds}>>`, `album.get(id): Promise<Blob>`, `album.remove(id)` — IndexedDB `akkordiy`, хранилище `album`
  - шаг **record**: большая красная кнопка «⏺ Запись», обратный отсчёт 3-2-1, таймер, «⏹ Стоп» (или автостоп через `seconds`), прослушать, «Сохранить в альбом» / «Ещё раз»; `MediaRecorder` с `audio/webm;codecs=opus` (если не поддерживается — `audio/mp4`); без микрофона — карточка «Запись не получится: микрофон выключен» и «Дальше»; `score null`
  - экран **album**: список треков (дата, название, урок), ▶ проиграть, 🗑 удалить (с подтверждением во внутреннем окне приложения, не `confirm()`)
- [ ] **Step 1: Implement**
- [ ] **Step 2: Manual check:** в Chrome на `localhost` записать 5 с, сохранить, перезагрузить страницу, трек проигрывается из альбома; удаление работает.
- [ ] **Step 3: Run** `npm test` → PASS
- [ ] **Step 4: Commit** `"Космический альбом: запись и прослушивание"`

---

### Task 13: Контент Космодрома К.1–К.6

**Files:**
- Create: `app/content/lessons/K1.json` … `K6.json`; Modify: `tests/content.test.mjs` (убрать К.1–К.6 из `TODO_LESSONS`)

**Interfaces:**
- Consumes: схема уроков (Task 5), песня `pozyvnye` (Task 3), общие реплики `common.json`
- Требования к содержанию (сверх Global Constraints):
  - каждый урок — ровно строка таблицы Планеты 1 в `docs/course-program.md` (раздел 1, «Планета 1. Космодром») и коды упражнений из «Справочника техники» (R1–R5, L1–L2): объяснение ребёнку — словами из колонки «Аккордий», повторы — из колонки «Повторы»; колонка «Папе» → поле `dad` урока и `dad` шагов; ❗ ошибка Аккордия → шаг `mistake`; видео из строки → шаг `video` в блоке `new` (с пометкой в реплике перед ним «посмотрим короткий мультик-урок»)
  - блоки по шаблону 0.2: ritual (приветствие; с К.3 — `tune`), warmup, new (схема «я-мы-ты»: показал → сделали вместе → сам), game (теория 1–2 мин + мини-игра из колонки «Теория/игра»), song, final (`finish`)
  - К.1: `show:{kind:'guitar'}` с кликабельными частями; «медведь/комарик» = `ear` `high-low` по струнам [6,1]; ❗ «гриф — это колесо»
  - К.2: посадка — `checklist` (стопы на полу, спина космонавта, гитара-мишка, гриф к звёздочке, ремень), «встал-сел-готов» ×3; пульс — `pulse` 8 шагов
  - К.3: `tune` по струнам [6,5,4,3,2,1] (с подсказкой «первый раз крутит папа»); мнемоника «Мой Альфа Дракон Гуляет Без Ежа» + предложение придумать свою; `record` «До» (все 6 струн)
  - К.4: `play` R1 targets [6] ×8, [5] ×8, [4] ×8 (`finger:'p'`), `play` R2 [6,5,4,3] ×4; `ear` `which-string` [6,5,4]; `song` pozyvnye green bars [0,1]
  - К.5: `play` R3 i→3, m→2, a→1 по 8; «дождик» `play` [1,2,3] ×4 (`finger:'ima'`); `ear` `up-down`; `song` pozyvnye green целиком
  - К.6: концерт: `checklist` «Паспорт Космодрома» (сел, настроил, назвал струны, сыграл басы, сыграл тонкие), `echo` (`input:'string'`, 2 такта), `song` pozyvnye green ×2, `record` «Первая посадка», финал объявляет Зимнюю планету
- [ ] **Step 1: Write** шесть JSON-файлов.
- [ ] **Step 2: Run** `npm test` → PASS (валидность, уникальность id, 240–660 с). Шаг `mistake` есть в каждом уроке, где в строке программы стоит ❗; в остальных — по желанию (Аккордий «иногда» ошибается)
- [ ] **Step 3: Manual check:** `?dev=1` — пройти К.1 и К.4 целиком (клавиши), реплики читаются естественно (запасной голос), нет повторов одних и тех же фраз подряд.
- [ ] **Step 4: Commit** `"Контент: Космодром К.1–К.6"`

---

### Task 13b: «Грамота» — шаг-викторина `quiz` и экран-шпаргалка (добавлено 12.12)

Решение папы: с самого начала нужна теория. Как обозначаются пальцы. Как обозначаются струны: номерами, английскими буквами и русскими названиями (ми, ля, ре, соль, си, ми). Как называются ноты (до, ре, ми, фа, соль, ля, си). Аккорды будут позже, по программе.

**Решения по подаче:**
- Пальцы правой руки:
  - **p** — Большой 🐸;
  - **i** — Указка;
  - **m** — Средняк;
  - **a** — Колечко.
- Пальцы левой руки:
  - **1** — Указка;
  - **2** — Средняк;
  - **3** — Колечко;
  - **4** — Малыш;
  - **0** — открытая струна, её не прижимают.
- Голосом: «левая Указка», «правый Средняк».
- Струны 6→1:
  - **ми** (E) — медведь;
  - **ля** (A) — волк;
  - **ре** (D) — лисичка;
  - **соль** (G) — зайка;
  - **си** (B) — птичка;
  - **ми** (E) — комарик.
- Две «ми» различаются: «толстая ми» — шестая, «тонкая ми» — первая.
- Буквы показываются как на тюнере (латиницей). Голосом их читают по-русски: «буква Е», «А», «Дэ», «Гэ», «Бэ».
- Си = **B**, как на тюнере. В поле `dad` поясняется, что в старых русских песенниках си пишут **H**.
- Ноты:
  - до C 🔴;
  - ре D 🟠;
  - ми E 🟡;
  - фа F 🟢;
  - соль G 🔵 (голубой);
  - ля A 🔷 (синий);
  - си B 🟣.
- Цвета нот уже заданы в Global Constraints.

**Files:**
- Create: `app/js/ui/steps/quiz.js`, `app/js/core/quiz-logic.js`, `app/js/ui/gramota.js` (экран `gramota`), `app/css/gramota.css`, `tests/quiz-logic.test.mjs`
- Modify: `app/js/core/lesson.js` (валидация `quiz`, `estimateSeconds`: 8 с на раунд + 6), `app/js/ui/lesson-player.js` (`BUILT_STEPS`), `app/js/ui/home.js` (кнопка «📖 Грамота»), `app/js/main.js` (регистрация экрана), `app/content/common.json` (группы `quiz`, `gramota`), `tests/lesson.test.mjs`, `tests/content.test.mjs`

**Interfaces:**
- Шаг: `{type:'quiz', id, kind:'string'|'finger'|'note', hand?:'right'|'left', ask:'number'|'name'|'letter'|'animal', items:[…], text}`.
  - `items`: для `string` — номера струн 1–6; для `finger` — `'p'|'i'|'m'|'a'` или `1–4`; для `note` — `'C'…'B'`.
  - Вопрос каждого раунда берётся из `common.quiz[kind][ask][item]`, например «Где струна ля?», «Покажи палец i», «Где нота ре?».
  - Ответ — нажатие на картинку: струны (`strings.js`), рука (`hand.js`, правая с p i m a или левая с 1–4) или семь цветных нот-плашек.
  - Верно: подсветка и короткая похвала с названием. Неверно: «Это ре. Ищем ля» и мягкая подсказка.
  - Счёт — `firstTry/rounds`.
- Подписи на картинке зависят от `ask`: правильный ответ не подписан, остальные подсказки видны.
- Экран `gramota` («Шпаргалка») — три вкладки:
  - «Пальцы»: обе руки с буквами, цифрами и именами;
  - «Струны»: номер, зверь, название, буква и цвет;
  - «Ноты»: до–си, буквы и цвета.
- Нажатие на струну или ноту на экране `gramota` озвучивает её название. Звук струны (`pluck`) тоже звучит: это показ, микрофон в это время выключен.

- [ ] **Step 1: Write failing tests.** `quiz-logic`:
  - раунды идут по `items`;
  - первая попытка засчитывается;
  - неверный ответ не продвигает раунд;
  - счёт.
  
  `lesson`:
  - валидация `quiz`: неизвестный `kind` или `item` даёт ошибку;
  - оценка длительности.
  
  `content`:
  - для каждого `quiz` в уроках есть строки `common.quiz`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS. Ручная проверка — `?dev=1&silent=1`, скриншоты 1280×800 и 1024×600.
- [ ] **Step 5: Commit** `"Грамота: викторина и шпаргалка (пальцы, струны, ноты)"`

### Task 13c: Нить «Грамота» в уроках К.1–К.6 и З.1–З.10 (добавлено 12.12)

В каждом уроке есть «минутка грамоты» на 1–2 минуты. Она объясняет одну идею (`say` + `show`) и закрепляет её шагом `quiz`. Порядок:
- **К.1:** номера струн 1–6 (первая — тонкая) и звери.
- **К.2:** пальцы правой руки p i m a; пальцы левой руки 1–4; 0 = открытая.
- **К.3:** названия струн 6→1: ми, ля, ре, соль, си, ми. Буквы E A D G B E как на тюнере. Две «ми».
- **К.4:** викторина по басам: 6, 5, 4 — ми, ля, ре, E A D.
- **К.5:** викторина по тонким струнам: 3, 2, 1 — соль, си, ми, G B E. Семь нот до–си, «лесенка», поём.
- **К.6:** «Паспорт грамоты», смешанная викторина.
- **З.1–З.10:** коротко.
  - З.2: «верх = первая, тонкая ми, E; низ = третья, соль, G».
  - З.6: до = C, красная.
  - З.8: ре = D, ми = E.
  - Викторины по нотам.

Длительности остаются в пределах 240–660 с. К.4 уже 654 с, поэтому там «минутку» берём за счёт сокращения одного повтора. Программа `docs/course-program.md` дополняется колонкой или строкой «Грамота» в таблицах К и З.

---

### Task 13d: «Объяснить всё» — словарик, объяснение до первого использования, «нажми — объясню» (добавлено 12.12)

Решение папы: всё непонятное надо объяснять, голосом или как-то иначе, и это должно быть встроено в обучение. Поводом стала «кочка»: её не понял даже взрослый.

**Правила:**
1. Ни один термин и ни один образ не звучит раньше, чем объяснён. Объяснение — голосом Аккордия плюс картинка, на которой видно, о чём речь.
2. Каждый шаг карточки «Что делать» и каждый термин на экране можно нажать. Аккордий объяснит подробнее и покажет движение.
3. Шаги карточки — буквальные действия, а не только метафоры: «Толкни струну к полу», а не «Толкни к кочке».

**Files:**
- Create: `app/content/terms.json` — словарик; владелец — контент.
- Create: `tests/terms.test.mjs`.
- Create: `app/js/ui/explain.js` — «нажми — объясню»: всплывающая подсказка с картинкой и голосом.
- Modify:
  - `app/js/ui/akkordiy.js` — термины в реплике подчёркнуты пунктиром, их можно нажать;
  - `app/js/ui/visuals/exercise-view.js` — шаги карточки нажимаются: длинное объяснение плюс показ этого шага в демо;
  - `app/js/ui/gramota.js` — вкладка «Словарик»;
  - `app/content/common.json` — у `howTo` появляется поле `explain`, длинная фраза для голоса;
  - `tools/gen_voice.py` — читает и `terms.json`.

**Interfaces:**
- Запись `terms.json`:
  `{id, word, forms:[…словоформы…], short (≤40 символов, на экран), explain (≤140, голос), tts?, show?:{kind,…}, introducedAt:"K1-05"}`
  - `introducedAt` — шаг урока, где термин объяснён впервые.
  - Id голосовых строк — `T-<id>`.
- `explain(term|howToStep, ui)`: облачко с `short` и картинкой `show`, голос `explain`, кнопка «Понятно ✓». Работает и вне урока, в «Шпаргалке».
- Тест «объяснено до использования»:
  - словоформы любого термина в `text`/`tts` уроков встречаются только в шаге `introducedAt` и после него, в порядке курса К.1…К.6, З.1…З.10;
  - сам шаг `introducedAt` содержит термин;
  - у каждого `howTo`-шага есть `explain`.

**Длительность.** Объяснения удлиняют уроки, поэтому верхняя граница теста поднимается до **720 с**. Решение контролёра: папа просит «растягивать и объяснять».

- [ ] Контент:
  - составить словарик по всем К и З урокам: гриф, лад, колок, подставка, розетка, тюнер, настройка, открытая струна, пульс, ритм, доля, такт, затакт, метроном, темп, табы, мелодия, нота, долгая нота, «верх/низ», «лесенка», «ходилка», лягушка-палец и др.;
  - выставить `introducedAt`;
  - где тест падает — добавить объяснение в урок;
  - написать `explain` для шагов `howTo`.
- [ ] Движок: `explain.js`, нажимаемые термины и шаги, вкладка «Словарик», `gen_voice` для `terms.json`; тихие скриншоты.
- [ ] Commit (по частям): `"Словарик и проверка «объяснено до использования»"`, `"Нажми — объясню: термины и шаги карточки"`

---

### Task 14: Контент Зимней планеты З.1–З.10

**Files:**
- Create: `app/content/lessons/Z1.json` … `Z10.json`; Modify: `tests/content.test.mjs` (`TODO_LESSONS` пуст)

**Interfaces:**
- Consumes: как Task 13 + песни `elochka`, `jingle`, шаги `song`, `melt`, `echo`
- Требования: таблица «Спецмиссия Зимняя планета» в `docs/course-program.md` построчно; разбивка «Ёлочки» 🟢 по урокам: З.3 `bars:[0,2]` (затакт + такты 1–2), З.4 `[0,4]` (часть A), З.5 `[5,8]`, З.6 и далее целиком; «в» и «н» объясняются с `show:{kind:'strings', highlight:[1,3]}` и дорожкой `labels:'vn'`; З.1 начинается с `song listenOnly` (Ёлочка red) и хлопков (`echo` `input:'clap'`); З.6 бонус — нота до (`show:{kind:'note', sf:'2-1'}`, `play` не используется для 2-1: вместо него `melt` с целями `['2-1']`, `label:'color'`) и `record`; З.7 — Jingle Bells green; З.8 день-игра (`melt` по `['1-0','3-0','2-1']`, `ear` `same-different`); З.9 репетиция порядка концерта (`checklist`: выход, поклон, объявить песню, сыграть, поклон); З.10 — концерт для мамы и Ванюши: `show` спрайт `crew/mom_baby_clap`, Ёлочка + Jingle Bells, `record` «Новогодний концерт», гирлянда (`chime('star')`) и `finish`
- [ ] **Step 1: Write** десять JSON-файлов.
- [ ] **Step 2: Run** `npm test` → PASS
- [ ] **Step 3: Manual check:** `?dev=1` — пройти З.3 и З.10 целиком.
- [ ] **Step 4: Commit** `"Контент: Зимняя планета З.1–З.10"`

---

### Task 15: Генерация голоса Аккордия

**Files:**
- Create: `tools/gen_voice.py`, `tools/test_gen_voice.py`, `app/audio/voice/*.mp3`, `app/audio/voice/manifest.json`

**Interfaces:**
- Consumes: формат реплик (Task 5), `tools/voices.json` (`akkordiy.voice_id`, `model_id`, `settings`)
- Produces:
  - `collect_lines(content_dir) -> list[dict(id, text, tts?)]` — тот же рекурсивный обход, что `voiceLines` (уроки + `common.json`)
  - `text_hash(s) -> str` = `sha1(s.encode('utf-8')).hexdigest()[:10]` (совпадает с `textHash` из Task 5)
  - `plan_jobs(lines, manifest, voice_dir) -> list[line]` — реплики без mp3 или с другим хешем
  - CLI: `python3 tools/gen_voice.py [--dry-run] [--only K1,K2] [--max-chars 30000]` — печатает число реплик и символов к генерации; при превышении `--max-chars` останавливается; запрос `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_64`, заголовок `xi-api-key` из `.env`, тело `{text: tts or text, model_id, voice_settings}`; mp3 пишется атомарно (временный файл → rename), манифест обновляется после каждого файла; ошибки HTTP печатаются без ключа; 3 повтора с паузой при 429/5xx
- [ ] **Step 1: Write the failing test** `tools/test_gen_voice.py` (unittest, временная папка): `collect_lines` находит вложенные `prompt`/`explain`; `text_hash('Привет, Фёдор!') == '73e7885b7a'`; `plan_jobs` пропускает реплику с совпавшим хешем и существующим mp3 и берёт изменённую.
- [ ] **Step 2: Run** `python3 -m unittest tools/test_gen_voice.py` → FAIL
- [ ] **Step 3: Implement** `gen_voice.py`.
- [ ] **Step 4: Run** тесты → PASS; затем `python3 tools/gen_voice.py --dry-run` — **если символов больше 30 000, показать число пользователю и ждать его согласия**; иначе сгенерировать: сначала `--only K1`, прослушать 3 случайные реплики (`afplay`), затем всё остальное.
- [ ] **Step 5: Manual check:** в приложении К.1 звучит голосом Аккордия, а не голосом браузера.
- [ ] **Step 6: Commit** `"Голос Аккордия: генерация реплик ElevenLabs"`

---

### Task 16: Офлайн (PWA), иконки, деплой, инструкция для папы

**Files:**
- Create: `app/manifest.webmanifest`, `app/sw.js`, `tools/build_precache.py`, `app/precache.json`, `app/assets/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `tests/precache.test.mjs`, `docs/install-android.md`; Modify: `app/index.html` (manifest, регистрация SW, `theme-color`)

**Interfaces:**
- Consumes: всё приложение
- Produces:
  - `tools/build_precache.py` → `app/precache.json` `{"version": "<sha1[:10] от всех файлов>", "files": [относительные пути всех файлов app/, кроме mic-test/, dev/, _*.json, precache.json, sw.js]}`
  - `sw.js`: при `install` кэширует `files` в `akkordiy-<version>`; `activate` удаляет старые кэши; `fetch`: cache-first для своих файлов, сеть — для остального (видео); новый `version` → новый кэш; страница показывает «Есть обновление — нажми, чтобы обновить» (без `alert`)
  - манифест: `name "Аккордий: гитара в космосе"`, `short_name "Аккордий"`, `start_url "./"`, `scope "./"`, `display "standalone"`, `orientation "any"`, `background_color "#0b1030"`, иконки из спрайта `akkordiy/wave.webp` (Pillow, фон `#0b1030`, maskable с отступом 20%)
- [ ] **Step 1: Write the failing test** `tests/precache.test.mjs`: каждый `bg`/`src`/`song`/спрайт и каждый mp3 из манифеста голоса, на которые ссылаются `planets.json` и уроки, есть в `precache.json.files`; каждый файл из списка существует.
- [ ] **Step 2: Run** → FAIL
- [ ] **Step 3: Implement** манифест, иконки, SW, `build_precache.py`; перед коммитом запустить `python3 tools/build_precache.py`.
- [ ] **Step 4: Run** `npm test` → PASS. Вручную: Chrome DevTools → Application: SW активен, манифест без ошибок; режим Offline → перезагрузка → К.1 открывается и звучит.
- [ ] **Step 5: Write** `docs/install-android.md` — пошагово для папы с планшетом: открыть ссылку в Chrome, разрешить микрофон, «⋮ → Добавить на главный экран / Установить приложение», первый запуск онлайн (докачается всё), проверить в авиарежиме, что открывается; как сохранить прогресс в файл (папина панель); что делать, если пропал звук или микрофон (настройки сайта в Chrome → Микрофон → Разрешить).
- [ ] **Step 6: Deploy** проверка приватности (grep из Global Constraints), `git push`, `gh run watch` → success, `curl -sI https://baskakovv.github.io/guitar-space/sw.js` → 200.
- [ ] **Step 7: Commit** `"PWA: офлайн, иконки, инструкция для папы"`

---

## Порядок и параллельность

- 1 → (2, 3, 4, 5 — независимы друг от друга) → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 15 → 16.
- 13 можно делать сразу после 5 (и 3 для песни), параллельно с 6–12; 14 — после 13.
- Голос для К.1–К.2 (задача 15 с `--only`) можно сгенерировать раньше остального, как только они готовы, чтобы Фёдор начал с настоящим голосом.
