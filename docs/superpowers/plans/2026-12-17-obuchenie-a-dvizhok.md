# Обучение 2А «Учебный движок» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Дать урокам повторение-«топливо», ритм-поезд, метеориты, пение, лёгкие аккорды, профессиональную запись длительностей и приёмов.

**Architecture:** Чистая логика живёт в `app/js/core/` без DOM и проверяется `node --test`; шаги в `app/js/steps/` рисуют и слушают микрофон через `mic-util.js`; прогресс расширяется новыми полями в `store/progress.js` без смены `schemaVersion`. Новые типы шагов добавляются в `STEP_TYPES` (`core/lesson.js`) и `BUILT_STEPS` (`ui/lesson-player.js`).

**Tech Stack:** ванильные ES-модули, Web Audio, canvas, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-obuchenie-design.md`

Порядок планов этапа: 2А движок → 2Б оркестр → 2В корабль и сюжет → 2Г уроки. На сайт всё выходит разом после 2Г.

## Global Constraints

- PWA без сборки, планшет 1280×800 горизонтально, проверять и 1024×600; всё работает без сети.
- Прогресс, звёзды и кепки Фёдора сохраняются при обновлении; `schemaVersion` остаётся 1.
- Уроки К и З не переделываются.
- Микрофон, `matchOnset`, `judgePass`, `judgeTiming` не меняются.
- Топливо: 150, 300, 480 секунд для первого, второго, третьего и следующих новых уроков дня.
- Подсказки: 0 палец и лад, 1 только лад, 2 только название, 3 «найди сам»; две ошибки подряд возвращают подсказку.
- Знаки заданий: «👏 Хлопаем», «👆 Стучим по экрану», «🎤 Поём», «🎸 Играем на гитаре».
- Без микрофона каждый шаг проходится кнопкой «Получилось ✓».
- Реплики: id и text, не длиннее 220 знаков; озвучка делается в 2Г.
- Проверки в браузере только `?dev=1&silent=1`, Chrome с `--mute-audio`, порт ≥ 8800.
- Коммит по явным путям, в конце `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. На сайт не выкладывать.

## Review Focus

1. Старый файл прогресса без новых полей и файл с мусором в них: звёзды целы, поля пустые, приложение открывается (Task 1).
2. Планшет перешёл через полночь или часы переведены назад: топливо не уходит в минус и не требует больше 480 с (Task 2).
3. Ребёнок стучит до счёта или двумя пальцами сразу: лишние касания не превращают верные в ошибки (Task 3).
4. Голос папы или низкий голос на октаву ниже: нота засчитывается в любой октаве (Task 6).
5. Карточка «нажми — объясню» открыта посреди падения метеорита или круга ритма: время стоит, попытка не сгорает (Task 4, Task 5).

---

### Task 1: Навыки и исчезающие подсказки

**Files:** Create `app/js/core/skills.js`; Modify `app/js/store/progress.js` (`emptyState`, `normalize`); Test `tests/skills.test.mjs`, `tests/progress.test.mjs`

**Interfaces — Produces:**
- `skillId.note(sf)` → `'n:2-1'`; `.rhythm(pattern)` → `'r:ta ti-ti'`; `.piece(song, level, [a,b])` → `'s:elochka:yellow:3-4'`; `.chord(name)` → `'c:Em'`
- `recordSkill(skills, id, ok, dateISO)` → новый объект; запись `{ok, miss, run, hint, last}` (`run` > 0 верных подряд, < 0 ошибок подряд)
- `hintFor(skills, id)` → 0..3; `weakness(entry, dateISO)` → число; `weakest(skills, ids, dateISO, n)` → id[]
- `progress.practice(s, id, ok, dateISO)` → состояние; `state.skills = {}`

- [ ] **Step 1: Падающие тесты**
```js
test('подсказка убирается после трёх верных подряд и возвращается после двух ошибок', () => {
  let k = {}; for (let i = 0; i < 3; i++) k = recordSkill(k, 'n:2-1', true, D); assert.equal(hintFor(k, 'n:2-1'), 1);
  for (let i = 0; i < 6; i++) k = recordSkill(k, 'n:2-1', true, D); assert.equal(hintFor(k, 'n:2-1'), 3);
  k = recordSkill(k, 'n:2-1', false, D); assert.equal(hintFor(k, 'n:2-1'), 3); k = recordSkill(k, 'n:2-1', false, D); assert.equal(hintFor(k, 'n:2-1'), 2);
});
test('слабее то, что чаще не выходит и давно не игралось; незнакомое — первым', () => {
  const k = { a: { ok: 9, miss: 1, run: 5, hint: 2, last: '2026-12-17' }, b: { ok: 3, miss: 7, run: -1, hint: 0, last: '2026-12-17' }, c: { ok: 9, miss: 1, run: 5, hint: 2, last: '2026-12-01' } };
  assert.deepEqual(weakest(k, ['a', 'b', 'c', 'd'], '2026-12-17', 4), ['d', 'c', 'b', 'a']);
});
test('старый прогресс и мусор в skills: звёзды целы, мусор отброшен', () => {
  const old = parse(JSON.stringify({ schemaVersion: 1, done: { K1: { stars: 3 } } })); assert.equal(old.done.K1.stars, 3); assert.deepEqual(old.skills, {});
  const bad = parse(JSON.stringify({ schemaVersion: 1, skills: { __proto__x: 1, 'n:1-0': { ok: 'x', hint: 99, last: 5 }, 'n:2-1': null } })); assert.deepEqual(bad.skills, { 'n:1-0': { ok: 0, miss: 0, run: 0, hint: 3, last: '' } });
});
```
- [ ] **Step 2:** `node --test tests/skills.test.mjs tests/progress.test.mjs` → FAIL, нет модуля `skills.js`
- [ ] **Step 3:** Реализовать. `weakness` = доля ошибок + min(дней без игры, 14)/14; без записи 2. В хранилище не больше 400 записей, лишними считаются самые давние.
- [ ] **Step 4:** та же команда → PASS
- [ ] **Step 5:** коммит «Навыки: что выходит, что нет, и когда убрать подсказку»

### Task 2: Топливо

**Files:** Create `app/js/core/fuel.js`, `app/js/ui/fuel.js`; Modify `app/js/store/progress.js`, `app/js/ui/lesson-player.js` (вход в урок), `app/js/ui/map.js`, `app/js/ui/home.js`, `app/content/common.json` (реплики `C-fuel-*`); Test `tests/fuel.test.mjs`, `tests/fuel-ui.test.mjs`

**Interfaces:**
- Consumes: `weakest`, `hintFor`, `skillId` (Task 1); `knownNotes`, `isUnlocked` (`store/progress.js`)
- Produces: `fuelNeed(s, dateISO)` → секунды; `needsFuel(s, lessonId, dateISO)` → boolean; `creditSec({score, elapsedSec, micOk})` → секунды; `buildFuelRun(s, {songs, known, dateISO, seed})` → шаги урока с `_fuel: true`; `state.fuel = {sec}`; `addFuel(s, sec)`; экран `fuel` с параметром `{then: lessonId}`

- [ ] **Step 1: Падающие тесты**
```js
test('первый новый урок дня 150 с, второй 300, дальше 480; новичку топливо не нужно', () => {
  assert.deepEqual([0, 1, 2, 5].map((n) => fuelNeed(stateWith({ old: 5, today: n }), D)), [150, 300, 480, 480]);
  assert.equal(fuelNeed(stateWith({ old: 2, today: 0 }), D), 0);
});
test('топливо не спрашиваем: папин ключ, повтор, начатый урок, бак полон', () => {
  for (const s of [unlocked, doneZ5, currentZ5, full]) assert.equal(needsFuel(s, 'Z5', D), false); assert.equal(needsFuel(empty, 'Z5', D), true);
});
test('засчитывается игра, а не ожидание: с микрофоном нужна оценка, без него время; не больше 120 с за шаг', () => {
  assert.equal(creditSec({ score: null, elapsedSec: 60, micOk: true }), 0); assert.equal(creditSec({ score: 0.2, elapsedSec: 60, micOk: true }), 60);
  assert.equal(creditSec({ score: null, elapsedSec: 60, micOk: false }), 60); assert.equal(creditSec({ score: 1, elapsedSec: 900, micOk: true }), 120);
});
test('часы назад и мусор: 0 ≤ бак, нужно не больше 480', () => { for (const sec of [-5, NaN, 'x', 1e9]) assert.ok(parse(json({ fuel: { sec } })).fuel.sec >= 0); assert.ok(fuelNeed(stateWith({ old: 5, today: 9 }), '2020-01-01') <= 480); });
test('набор: только знакомое, соседние игры разные, последняя — любимая песня', () => {
  const r = buildFuelRun(S, { songs, known, dateISO: D, seed: 1 }); assert.ok(r.length >= 2 && r.length <= 3);
  for (let i = 1; i < r.length; i++) assert.notEqual(r[i].type, r[i - 1].type); assert.equal(r.at(-1).type, 'song'); assert.ok(r.filter((s) => s.type === 'melt').every((s) => s.targets.every((t) => known.has(t))));
});
test('новый урок без топлива открывает машинное отделение, набрали — сразу урок; завершённый новый урок опустошает бак', …)
```
- [ ] **Step 2:** `node --test tests/fuel.test.mjs tests/fuel-ui.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать. Любимая песня — с наибольшим числом звёзд, при равенстве последняя. Экран показывает бак, который растёт после каждой игры; не хватило — собирается ещё набор с другим `seed`. Кнопка «Домой» есть всегда, набранное хранится.
- [ ] **Step 4:** та же команда → PASS; `npm test` → новых падений нет
- [ ] **Step 5:** коммит «Топливо: знакомые игры перед новым уроком»

### Task 3: Модель ритма

**Files:** Create `app/js/core/rhythm.js`; Test `tests/rhythm.test.mjs`

**Interfaces — Produces:**
- `parseRhythm(pattern, {meter = 4})` → `{notes: [{beat, dur, rest, token}], onsets: number[], bars, totalBeats}`
- токены: `ta` 1, `ti-ti` ½+½, `ta-a` 2, `ta-a-a` 3, `ta-a-a-a` 4, `ta.ti` 1½+½, `sh` пауза 1
- `wagons(parsed)` → `[{bar, beat, parts: [{dur, rest, from}]}]`, один вагон на долю
- `judgeRhythm(onsets, tapsMs, msPerBeat, {startMs, tol})` → `{notes: [{state: 'hit'|'early'|'late'|'miss', errMs}], extra, accuracy}`
- `RHYTHM_COUNT(parsed)` → подписи счёта («раз», «и», «два»)

- [ ] **Step 1: Падающие тесты**
```js
test('четыре четверти, половинные и восьмые заполняют такт ровно', () => { for (const p of ['ta ta ta ta', 'ta-a ta-a', 'ti-ti ti-ti ta sh', 'ta.ti ta-a', 'ta-a-a-a']) assert.equal(parseRhythm(p).bars, 1); });
test('неполный такт — ошибка с понятным текстом', () => assert.throws(() => parseRhythm('ta ta ta'), /такт/));
test('половинная занимает два вагона, две восьмые один', () => { const w = wagons(parseRhythm('ta-a ti-ti sh')); assert.equal(w.length, 4); assert.equal(w[1].parts[0].from, 0); assert.equal(w[2].parts.length, 2); assert.equal(w[3].parts[0].rest, true); });
test('рано, поздно, мимо; лишние касания до счёта и вторым пальцем верных не портят', () => {
  const r = judgeRhythm([0, 1, 2, 3], [-900, 0, 12, 1150, 1840], 1000, { startMs: 0, tol: 0.3 });
  assert.deepEqual(r.notes.map((n) => n.state), ['hit', 'late', 'early', 'miss']); assert.equal(r.extra, 2);
});
```
- [ ] **Step 2:** `node --test tests/rhythm.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать. Касание достаётся ближайшей ноте в пределах `tol` доли; отклонение до `tol / 3` доли — `hit`, дальше `early` или `late`; в точность `early` и `late` идут за ½. Касания ближе 60 мс к засчитанному и раньше `startMs − tol` доли — лишние, точность не снижают.
- [ ] **Step 4:** PASS
- [ ] **Step 5:** коммит «Ритм: такты, вагоны и оценка ударов»

### Task 4: Шаг «Ритм-поезд»

**Files:** Create `app/js/steps/rhythm.js`, `app/js/ui/rhythm-train.js`, `app/css/rhythm.css`; Modify `app/js/core/lesson.js`, `app/js/ui/lesson-player.js`, `app/index.html`; Test `tests/rhythm-step.test.mjs`, `tests/lesson.test.mjs`

**Interfaces:**
- Consumes: Task 3; `practice`, `skillId.rhythm` (Task 1)
- Produces: шаг `{type: 'rhythm', prompt, pattern, meter: 3|4, tempo, ways: ['listen','clap','tap','string'], string?: 1..6, rounds?: 1}`; `createTrain(parsed) → {el, at(beat), mark(idx, state), reset(), destroy()}`

- [ ] **Step 1: Падающие тесты:** проверка урока принимает верный шаг и отвергает неполный такт, неизвестный `way` и `string` без номера струны; путь идёт по порядку `ways`; касание засчитывается в `tap`, звук микрофона — в `clap` и `string`; открытая карточка объяснения останавливает круг, и он начинается заново без потери попытки; отмена убирает таймеры и узлы; без микрофона `clap` и `string` дают «Получилось ✓»; `score` — среднее по оценённым способам.
- [ ] **Step 2:** `node --test tests/rhythm-step.test.mjs tests/lesson.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать на `createRoundGate` (`steps/pulse-logic.js`), счёт голосом — готовые реплики отсчёта. Щелчки приложения в `clap` и `string` звучат только на вступлении: иначе микрофон примет их за игру.
- [ ] **Step 4:** PASS; снимок 1280×800 и 1024×600: вагоны целиком, кнопка «Дальше» не накрывает поезд
- [ ] **Step 5:** коммит «Ритм-поезд: услышал, хлопнул, простучал, сыграл»

### Task 5: Шаг «Метеориты»

**Files:** Create `app/js/core/meteors.js`, `app/js/steps/meteors.js`, `app/css/meteors.css`; Modify `core/lesson.js`, `ui/lesson-player.js`, `app/index.html`; Test `tests/meteors.test.mjs`

**Interfaces:**
- Consumes: Task 1; `kidPlayed` (`core/match.js`)
- Produces: шаг `{type: 'meteors', prompt, targets: sf[], rounds, fallSec: 6..15, label: 'note'|'color'|'staff'|'string'}`; `createMeteors({targets, rounds, fallMs, seed}) → {feed(freq, tMs), tick(tMs), pause(tMs), resume(tMs), view()}`

- [ ] **Step 1: Падающие тесты:** верная нота сбивает нижний подходящий; одинаковые цели не идут подряд; неверная ничего не сбивает и пишется в навыки; упавший возвращается позже медленнее в 1,3 раза, жизни не отнимаются; пауза на 10 с не сдвигает падение; без микрофона «Получилось ✓» сбивает нижний; `score` = сбитые с первого раза / `rounds`.
- [ ] **Step 2:** `node --test tests/meteors.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать; рядом гриф с подсказкой уровня `hintFor`.
- [ ] **Step 4:** PASS
- [ ] **Step 5:** коммит «Метеориты: узнать ноту и успеть сыграть»

### Task 6: Шаг «Голос-ракета»

**Files:** Create `app/js/core/sing.js`, `app/js/steps/sing.js`, `app/css/sing.css`; Modify `core/lesson.js`, `ui/lesson-player.js`, `app/index.html`; Test `tests/sing.test.mjs`

**Interfaces — Produces:** шаг `{type: 'sing', prompt, notes: sf[], rated: boolean}`; `createSing({midis, holdMs = 600, cents = 80}) → {feed(freq, tMs) → {height, on, done}, current(), result() → 0..1}`

- [ ] **Step 1: Падающие тесты:** нота засчитана после 600 мс удержания в ±80 центов; октавой ниже и выше — тоже; скачок мимо короче 150 мс удержание не сбрасывает; после 12 с без попадания ракета идёт к следующей ноте; `rated: false` всегда даёт `score: null`; при `rated: true` `score` не ниже 0.34, чтобы пение не закрывало урок; без микрофона — «Спели ✓» и `null`.
- [ ] **Step 2:** `node --test tests/sing.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать на событии `note` микрофона; образец играется до пения и заглушается через `muteFor`.
- [ ] **Step 4:** PASS
- [ ] **Step 5:** коммит «Голос-ракета: поём ноты»

### Task 7: Шаг «Лёгкий аккорд»

**Files:** Create `app/js/core/chords.js`, `app/js/steps/chord.js`, `app/css/chord.css`; Modify `core/lesson.js`, `ui/lesson-player.js`, `app/index.html`; Test `tests/chords.test.mjs`

**Interfaces — Produces:** `EASY_CHORDS = {Em: {sf: ['3-0','2-0','1-0'], fingers: {}}, C: {sf: ['3-0','2-1','1-0'], fingers: {'2-1': 1}}, G7: {sf: ['3-0','2-0','1-1'], fingers: {'1-1': 1}}, Am: {sf: ['3-2','2-1','1-0'], fingers: {'3-2': 2, '2-1': 1}}, G: {sf: ['3-0','2-0','1-3'], fingers: {'1-3': 3}}}`; `createChordDrill({chords, changes}) → {phase(), feed(freq, tMs), view(), result()}`; шаг `{type: 'chord', prompt, chords: string[], parts: ['shape','strings','strum','change'], changes: 8, tempo}`

- [ ] **Step 1: Падающие тесты:** состав: Em = G B E, C = G C E, G7 = G B F, Am = A C E, G = G B G; струны проверяются по одной от третьей к первой, неверная не двигает; в `strum` засчитывается удар с любой нотой аккорда; в `change` удар чужого аккорда не засчитан; неизвестный аккорд отвергает проверка урока; навык `c:<имя>` пишется.
- [ ] **Step 2:** `node --test tests/chords.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать; форма рисуется большим грифом `createFretboard`. В `change` засчитывается нота, которой нет в прежнем аккорде; общая нота годится, если отличающихся не слышно, но удар пришёл вовремя.
- [ ] **Step 4:** PASS
- [ ] **Step 5:** коммит «Лёгкие аккорды: форма, струны, удар, смена»

### Task 8: Знак «что делать»

**Files:** Create `app/js/ui/action-cue.js`; Modify `app/js/ui/lesson-player.js`, `app/css/player.css`; Test `tests/action-cue.test.mjs`

**Interfaces — Produces:** `cueOf(step)` → `'clap'|'tap'|'sing'|'guitar'|null`; `CUES = {clap: ['👏','Хлопаем'], tap: ['👆','Стучим по экрану'], sing: ['🎤','Поём'], guitar: ['🎸','Играем на гитаре']}`; `ui.cue(kind)` для шагов, где способ меняется по ходу

- [ ] **Step 1: Падающие тесты:** `play, song, melt, meteors, chord, checkStrings, record` и `echo` с `input: 'string'` → `guitar`; `echo` с `clap` и `pulse` с `clap` → `clap`; `pulse` с `tap` → `tap`; `sing` → `sing`; `say, quiz, finish` → `null`; знак стоит первые 2 с крупно, потом маленьким в углу и снимается с шагом.
- [ ] **Step 2:** `node --test tests/action-cue.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать; нажатие на маленький знак повторяет его голосом.
- [ ] **Step 4:** PASS; `npm test` → новых падений нет
- [ ] **Step 5:** коммит «Всегда видно, что делать: хлопать, стучать, петь или играть»

### Task 9: Запись длительностей и приёмов

**Files:** Create `app/js/ui/scene/notation.js`; Modify `app/js/core/song.js` (`timeline`), `app/js/ui/scene/{scene,paint,layout}.js`, `app/js/steps/song-logic.js`, `app/js/steps/song.js`; Test `tests/notation.test.mjs`, `tests/scene.test.mjs`, `tests/song-logic.test.mjs`

**Interfaces — Produces:** нота песни `{sf, d, tech?: 'h'|'p'|'b', semis?: 1|2}`; `timeline().events[i].tech`, `.semis`; `timeline().rests = [{beat, durBeats}]`; `glyphOf(durBeats)` → `'whole'|'half.'|'half'|'quarter.'|'quarter'|'eighth'|'sixteenth'`; `beams(events, beatsPerBar)` → пары индексов; `scoredEvents(events)` — без нот с `tech`

- [ ] **Step 1: Падающие тесты**
```js
test('значки по длительности', () => assert.deepEqual([4, 3, 2, 1.5, 1, 0.5, 0.25].map(glyphOf), ['whole', 'half.', 'half', 'quarter.', 'quarter', 'eighth', 'sixteenth']));
test('две восьмые одной доли под общей перекладиной, через долю — нет', …);
test('нота с приёмом не идёт в ошибки и в знаменатель, но услышанная засчитана', …);
test('дуга H и P идёт от предыдущей ноты к этой; у подтяжки «½» или «1 тон»', …); // по надписям fakeCanvas
test('песня без tech и пауз рисуется и оценивается как раньше', …);
```
- [ ] **Step 2:** `node --test tests/notation.test.mjs tests/scene.test.mjs tests/song-logic.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать. Значки рисуются контуром, без музыкального шрифта. Ряд значков стоит над слогами; на низком экране первым пропадает он, а не слоги.
- [ ] **Step 4:** PASS; `scene.mjs` → «ВСЁ OK»; снимки песни с восьмыми, паузой, H, P и подтяжкой просмотрены глазами
- [ ] **Step 5:** коммит «Дорожка: длительности и приёмы как в настоящих табах»

### Task 10: Репетиционная: ритм для Фёдора и папы, дуэль

**Files:** Create `app/content/rhythms.json`, `app/js/core/rhythm-hall.js`, `app/js/ui/rhythm-hall.js`; Modify `store/progress.js`, `main.js`; Test `tests/rhythm-hall.test.mjs`

**Interfaces:**
- Consumes: Task 3, `createTrain` (Task 4)
- Produces: `rhythms.json = {kid: [{id, title, pattern, meter, tempo}] × 12, dad: [...] × 16}`; `state.rhythm = {kid: {id: {best, stars}}, dad: {...}}`; `recordRhythm(s, who, id, accuracy)`; `duel({rounds: 4}) → {turn(), add(accuracy), winner()}`; экран `rhythm`

- [ ] **Step 1: Падающие тесты:** каждый рисунок из файла разбирается без ошибок; папины рекорды не меняют `kid`, `trainings`, звёзды и кепки; уровень открывается после двух звёзд на предыдущем; в дуэли ходы чередуются, у каждого свой рисунок, разница меньше 3 % — ничья; поля переживают `parse`.
- [ ] **Step 2:** `node --test tests/rhythm-hall.test.mjs` → FAIL
- [ ] **Step 3:** Реализовать. Папины уровни: восьмые, пауза на первую долю, нота с точкой, счёт на три, синкопа, шаг к рисунку боя.
- [ ] **Step 4:** PASS
- [ ] **Step 5:** коммит «Репетиционная: ритм для двоих и дуэль»

## После задач
`npm test`; `tools/build_precache.py` видит новые файлы; `scene.mjs` «ВСЁ OK»; проверка приватности. Независимая проверка ветки (opus) — одна на весь этап, после 2Г: папа попросил готовое целиком. Затем план 2Б.
