# Сцена песни (этап 1А) — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Песня играется на одной сцене: гриф сверху, дорожка во всю ширину, спокойные отметки попадания и промаха, темп в ♩ и процентах, картинка оживает от верных нот.

**Architecture:** Чистая логика и раскладка (`scene/logic.js`, `scene/layout.js`, `scene/note-view.js`) → рисование на прозрачном canvas (`scene/paint.js`, `scene/theme.js`) → компонент `scene/scene.js` с вызовами нынешней дорожки и подсказки → `steps/song.js` меняет `createLane` + `createFretHint` на одну сцену, живущую весь шаг. Микрофон, оценка и режимы остаются в `song.js`.

**Tech Stack:** vanilla ES-модули без сборки, canvas 2D, `node --test` с `tests/fixtures/fake-dom.mjs`, headless Chrome (playwright-core) для снимков.

**Spec:** `docs/superpowers/specs/2026-12-17-song-scene-design.md`. Вид: `docs/superpowers/mockups/2026-12-17-song-scene.html` (функции `gem`, `badge`, `played`, `neck`, `marks`, `arrow`, `scene` — образец рисунка; где числа расходятся, верны спека и этот план).

## Global Constraints

- Эталон — планшет 1280×800 CSS px, горизонтально; ещё проверяем 1280×728 и 1024×600.
- В «Песне» на 1280×800 кружок ноты ≥ 56 px в поперечнике; дорожка не ниже 170 px нигде.
- Гриф: около трети высоты сцены в «Песне», около 55 % в разучивании, переход 0,4 с (при «уменьшить движение» — сразу).
- Отметки: отсвет линии и кольцо около 0,35 с; искр, дрожи, заливки экрана и звуков ошибки нет; в «Песне» подписей «Не та…» нет.
- Темп: 100 % = `song.tempo[level]`; пределы 50–120 %; кнопки — до ближайших 5 ударов; хранится в ударах в минуту.
- Оценка не меняется: `judgePass`, `judgeTiming`, `matchOnset`, `recordSong` не трогаем. Упражнения, «Растопи лёд», эхо и пульс не меняются.
- Без новых зависимостей, картинок и озвучки. Шрифт — системный `--font`. Цвета сцены только в `scene/theme.js`.
- Браузерные проверки: `?dev=1&silent=1`, Chrome с `--mute-audio`, свой сервер на порту ≥ 8800, после работы гасить; порт 8765 не трогать.
- Коммит: `git commit -m "…" -- <пути>` (пути массивом zsh), в конце `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Перед выкладкой `git grep -n -i -f .private-words -- app docs tools tests` пусто (слова не печатать).

## Review Focus

1. **Микрофон с большой или неизвестной задержкой** — нота не объявляется пропущенной раньше, чем могла прийти; пришедшая верная нота всё равно становится верной (Task 1, тест `missedNow`; Task 5, тест «hit после miss»).
2. **«Кусочек» по кругу** — каждый круг начинается чистым: отметки, серия и тепло сброшены, большой гриф не прыгает (Task 5, тест `load`).
3. **«Стоп» или объяснение посреди песни** — сцена замирает, цикл кадров останавливается, цветной отсвет не зависает (Task 5, тест «в покое кадров нет»; Task 8).
4. **Аккорд и лад выше 5-го из песенника** — все струны и метки видны, название не обрезано (Task 2, тест `frets: 12`; Task 4, тест аккорда).
5. **Поворот, полный экран или смена размера во время игры** — раскладка пересчитывается, ноты остаются у линии (Task 5, тест `resize`; Task 8).

---

### Task 1: Логика сцены

**Files:** Create `app/js/ui/scene/logic.js`; Test `tests/scene-logic.test.mjs`

**Interfaces:**
- Consumes: `parseSF`, `midiToName`, `OPEN_STRINGS` (`core/notes.js`); события `{beat, durBeats, sf: string[], midis: number[]}`.
- Produces:
  - `sceneTargets(events, beatNow) → {now: number, next: number}` — индексы, −1 если нет. now — первая нота с `beat + min(durBeats, 0.5) > beatNow`, открытые струны тоже; next — первая после неё с другими `sf`.
  - `targetsAt(events, idx) → {now, next}` — для «Жду».
  - `heardSpot(midi, targetSf, frets) → {string, fret} | null` — та же струна, если `0 ≤ fret ≤ frets`; иначе ближайшая по номеру струна, при равенстве — ближе по ладу.
  - `heardText(midi | null, midis) → string`
  - `MISS_SLACK_MS = 150`; `missedNow({events, marked: Set, beatNow, msPerBeat, windowMs, latencyMs, fromBeat = 0}) → number[]` — нота пропущена, когда `(beatNow − beat) · msPerBeat > windowMs + latencyMs + MISS_SLACK_MS` и `beat ≥ fromBeat`.
  - `heatOf(states: Map, total) → 0..1` — доля `'hit'`.
  - `barStates(events, states, beatNow, {beatsPerBar, countInBeats, totalBeats}) → Array<{fill: 0..1, bad: boolean}>`

- [ ] **Step 1: Написать падающие тесты**

```js
test('sceneTargets: открытая струна тоже цель; повтор той же ноты не «следующая»', () => {
  const E = [ev(0, '1-0'), ev(1, '1-0'), ev(2, '2-1')];
  assert.deepEqual(sceneTargets(E, -1), { now: 0, next: 2 });
  assert.deepEqual(sceneTargets(E, 0.5), { now: 1, next: 2 });
  assert.deepEqual(sceneTargets(E, 2.6), { now: -1, next: -1 });
});
test('heardSpot: та же струна, соседняя, нигде', () => {
  assert.deepEqual(heardSpot(62, '2-1', 5), { string: 2, fret: 3 });
  assert.deepEqual(heardSpot(60, '1-0', 5), { string: 2, fret: 1 });
  assert.equal(heardSpot(30, '1-0', 5), null);
});
test('heardText: нота, диез, октава, без высоты', () => {
  assert.equal(heardText(60, [64]), 'Не та: слышу до');
  assert.equal(heardText(56, [55]), 'Не та: слышу соль-диез');
  assert.equal(heardText(52, [64]), 'Не та октава');
  assert.equal(heardText(null, [64]), 'Не та');
});
test('missedNow: ждёт окно, задержку и запас; отмеченное и ноты до fromBeat не трогает', () => {
  const p = { events: [ev(1, '1-0'), ev(2, '1-0')], marked: new Set(), msPerBeat: 1000, windowMs: 180, latencyMs: 100 };
  assert.deepEqual(missedNow({ ...p, beatNow: 1.42 }), []);
  assert.deepEqual(missedNow({ ...p, beatNow: 1.44 }), [0]);
  assert.deepEqual(missedNow({ ...p, beatNow: 1.44, marked: new Set([0]) }), []);
  assert.deepEqual(missedNow({ ...p, beatNow: 1.44, fromBeat: 2 }), []);
});
test('heatOf и barStates: доля верных; такт с ошибкой помечен', () => {
  const E = [ev(2, '1-0'), ev(3, '1-0'), ev(4, '1-0')], st = new Map([[0, 'hit'], [1, 'wrong']]);
  assert.equal(heatOf(st, 4), 0.25); assert.equal(heatOf(new Map(), 0), 0);
  assert.deepEqual(barStates(E, st, 5, { beatsPerBar: 2, countInBeats: 2, totalBeats: 6 }), [{ fill: 1, bad: true }, { fill: 0.5, bad: false }]);
});
```

- [ ] **Step 2:** `node --test tests/scene-logic.test.mjs` → FAIL: `Cannot find module …/scene/logic.js`
- [ ] **Step 3:** Реализовать функции выше (без DOM).
- [ ] **Step 4:** Та же команда → PASS, 5 тестов.
- [ ] **Step 5:** Commit `Сцена песни: логика целей, услышанной ноты и пропуска`.

### Task 2: Раскладка

**Files:** Create `app/js/ui/scene/layout.js`; Test `tests/scene-layout.test.mjs`

**Interfaces:**
- Produces: `sceneLayout({w, h, grow, neck: boolean, frets}) → {neck: {x, y, w, h} | null, lane: {y, h}, nowX, ppb, r, rowGap, top, cat: {x, y, h}, legend: boolean}`. `grow` 0…1 (уже со сглаживанием); `top` — y первой струны от верха дорожки; `r` — радиус ноты; `legend` — есть ли место буквам p i m a (`neck` при `grow < 0.5` или без грифа).
- Числа: высота грифа `h · (0.335 → 0.55)`, но не больше `h − 170 − зазор`; без грифа дорожка 62 % высоты; линия «сейчас» на `max(0.27·w, 120)`; `r = min(0.64·rowGap, 40)`, между рядами 0,13 высоты дорожки.

- [ ] **Step 1: Написать падающие тесты** — размеры сцены: 1280×620, 1280×548, 1024×430, 1024×352 (со строкой «Такты:»); для каждого `grow` 0 и 1, `frets` 5 и 12, `neck` true и false:

```js
for (const c of cases) test(`раскладка ${c.name}`, () => {
  const L = sceneLayout(c);
  if (L.neck) { assert.ok(L.neck.y >= 0 && L.neck.y + L.neck.h <= L.lane.y); assert.ok(L.cat.x >= L.neck.x + L.neck.w); }
  else assert.ok(L.lane.h >= c.h * 0.6);
  assert.ok(L.lane.h >= 170 && L.lane.y + L.lane.h <= c.h);
  assert.ok(L.top - L.r >= 14, 'над первой струной есть место номеру такта');
  assert.ok(L.top + 5 * L.rowGap + L.r <= L.lane.h - 18, 'под шестой струной есть место слогу');
  assert.ok(L.cat.x + L.cat.h * 0.75 <= c.w + 1 && L.cat.y >= 0);
});
test('1280×620, песня: нота ≥ 56 px, гриф около трети; разучивание: около 55 %', () => {
  const a = sceneLayout({ w: 1280, h: 620, grow: 0, neck: true, frets: 5 }), b = sceneLayout({ w: 1280, h: 620, grow: 1, neck: true, frets: 5 });
  assert.ok(a.r * 2 >= 56); assert.ok(a.neck.h / 620 > 0.3 && a.neck.h / 620 < 0.36);
  assert.ok(b.neck.h / 620 > 0.52 && b.neck.h / 620 < 0.57); assert.ok(b.neck.w > a.neck.w * 1.3);
});
```

- [ ] **Step 2:** `node --test tests/scene-layout.test.mjs` → FAIL, модуля нет.
- [ ] **Step 3:** Реализовать `sceneLayout`. Если тест показывает, что числа выше не сходятся на малом экране, уменьшается `r`, а не границы.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Сцена песни: раскладка`.

### Task 3: Темп в ударах и процентах

**Files:** Create `app/js/core/song-tempo.js`, `app/js/ui/song-tempo-ctl.js`; Modify `app/js/steps/song-logic.js` (`tempoAdvice`), `app/js/ui/songs.js` (`paint` в `showCard`), `app/css/song.css`; Test `tests/song-tempo.test.mjs`, `tests/song-logic.test.mjs`

**Interfaces:**
- Produces:
  - `songTempoRange(full, start = full) → {min, max}` — `min = min(start, max(30, round(full·0.5)))`, `max = max(start, round(full·1.2))`
  - `stepTempo(t, dir: -1 | 1, range) → number` — ближайшее кратное 5 в эту сторону, в пределах
  - `tempoPercent(t, full) → number`; `tempoText(t, full) → '♩ = 56 · 80 %'` (пробел перед % неразрывный); без `full` — только `♩ = 56`
  - `createSongTempo({tempo, full, onChange}) → {el, down, up, get(), set(t), setFull(full), setDisabled(on), hint(on), destroy()}` — тот же набор, что у `createTempoControl`, плюс `setFull`; внутри 🐢, крупно `♩ = 56`, мелко `80 % от 70`, 🐇, `input[type=range]` с `aria-label="Темп"`
  - `tempoAdvice({accuracy, tempo, base, min = 0})` — «помедленнее» не ниже `min`; если ниже некуда, `{action: null, tempo, line: null}`

- [ ] **Step 1: Написать падающие тесты**

```js
test('пределы 50–120 %, старт шага входит в пределы', () => {
  assert.deepEqual(songTempoRange(70), { min: 35, max: 84 });
  assert.deepEqual(songTempoRange(100, 40), { min: 40, max: 120 });
  assert.deepEqual(songTempoRange(50), { min: 30, max: 60 });
});
test('шаг кнопок — до кратного 5 и не за предел', () => {
  const r = { min: 35, max: 84 };
  assert.deepEqual([stepTempo(56, 1, r), stepTempo(56, -1, r), stepTempo(60, 1, r), stepTempo(83, 1, r), stepTempo(35, -1, r)], [60, 55, 65, 84, 35]);
});
test('подпись', () => { assert.equal(tempoText(56, 70), '♩ = 56 · 80 %'); assert.equal(tempoText(56), '♩ = 56'); });
test('совет «помедленнее» не уходит ниже предела', () => {
  assert.equal(tempoAdvice({ accuracy: 0.3, tempo: 57, base: 70, min: 35 }).tempo, 50);
  assert.equal(tempoAdvice({ accuracy: 0.3, tempo: 52, base: 100, min: 51 }).tempo, 51);
  assert.equal(tempoAdvice({ accuracy: 0.3, tempo: 50, base: 100, min: 50 }).action, null);
});
test('createSongTempo: ползунок и кнопки зовут onChange, setDisabled молчит', () => { /* fake-dom: up → 60, input range 41 → 41, после setDisabled(true) кнопки и ползунок disabled */ });
```

- [ ] **Step 2:** `node --test tests/song-tempo.test.mjs tests/song-logic.test.mjs` → FAIL: нет модуля и `min` не учитывается.
- [ ] **Step 3:** Реализовать; в `songs.js` строка рекорда: `Лучшее: ⭐⭐ · темп ${tempoText(l.tempo, tempos[l.level])}`.
- [ ] **Step 4:** → PASS; `npm test` зелёный.
- [ ] **Step 5:** Commit `Темп песни: удары в минуту и проценты, ползунок`.

### Task 4: Вид ноты и рисование

**Files:** Create `app/js/ui/scene/theme.js`, `app/js/ui/scene/note-view.js`, `app/js/ui/scene/paint.js`, `tests/fixtures/fake-canvas.mjs`; Test `tests/scene-paint.test.mjs`

**Interfaces:**
- Consumes: `sceneLayout` (Task 2); `midiToName`, `stringColor`, `parseSF`; `leftFingerFor`, `rhythmSyllable` (`visuals/geometry.js`).
- Produces:
  - `SPACE` — объект цветов сцены (полоса дорожки, линия, гриф, подписи, `ok`, `no`, `off`); на этапе 1Б рядом встанет `STUDIO`.
  - `noteView({state: null | 'hit' | 'wrong' | 'miss', ageMs, calm}) → {alpha, grey, ring: null | 'ok' | 'no', badge: null | 'ok' | 'no', scale}`
  - `createPainter({theme, makeCanvas}) → {band, strings, neck, note, chord, syllable, barline, nowLine, ring, hop, plate, tag, arrow, reset()}` — каждая функция первым доводом берёт `ctx`; `hop` — пунктир от нынешней метки грифа к следующей; готовые картинки кружков, полосы и грифа кэшируются, `reset()` чистит кэш при смене размера.
  - `fakeCanvas() → {ctx, texts: Array<{t, x, y, alpha}>, calls: string[]}`

- [ ] **Step 1: Написать падающие тесты**

```js
test('noteView по таблице спеки', () => {
  const v = (state, ageMs = 1000) => noteView({ state, ageMs, calm: false });
  assert.deepEqual(v(null), { alpha: 1, grey: false, ring: null, badge: null, scale: 1 });
  assert.deepEqual(v('hit'), { alpha: 1, grey: false, ring: 'ok', badge: 'ok', scale: 1 });
  assert.deepEqual(v('wrong'), { alpha: 0.6, grey: false, ring: 'no', badge: 'no', scale: 1 });
  assert.deepEqual(v('miss'), { alpha: 0.32, grey: true, ring: null, badge: null, scale: 1 });
  assert.ok(noteView({ state: 'hit', ageMs: 130, calm: false }).scale <= 1.1);
  assert.equal(noteView({ state: 'hit', ageMs: 130, calm: true }).scale, 1);
});
test('верная нота сохраняет номер лада', () => { /* painter.note(ctx, {fret: 3, view: noteView({state:'hit',ageMs:1000})…}) → texts содержит '3' */ });
test('гриф: номера ладов 1…12, палец и название на яркой метке; метка 12-го лада внутри грифа', () => { /* neck + marks, frets 12 */ });
test('аккорд: шесть номеров, имя, стрелка только когда up задан', () => { /* events.up undefined → нет вызова arrow */ });
```

- [ ] **Step 2:** `node --test tests/scene-paint.test.mjs` → FAIL, модулей нет.
- [ ] **Step 3:** Перенести рисунок из макета (`gem`, `badge`, `tickMark`, `crossMark`, `neck`, `marks`, `arrow`, полоса, струны), цвета — из `theme`. Буква p i m a — кружок 11 px у нижнего края ноты (`FINGER` цвета из `visuals/finger-style.js`).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Сцена песни: рисование нот, грифа и отметок`.

### Task 5: Компонент сцены

**Files:** Create `app/js/ui/scene/scene.js`, `app/js/ui/scene/fps-guard.js`, `app/css/scene.css` (подключить в `app/index.html` после `song.css`); Test `tests/scene.test.mjs`

**Interfaces:**
- Consumes: Task 1, 2, 4; `createStreak({every: 5})` (`visuals/lane-fx.js`).
- Produces: `createSongScene(host, {neck: boolean, frets, showFingers, onHeat?, onStreak?, env?}) → scene`:
  - `load({events, beatsPerBar, countInBeats, totalBeats, firstBarNo, fingers: string[], count = true, countLabels = null})` — новый прогон: отметки, серия, тепло сброшены; размер грифа сохраняется
  - `update(beat)`, `mark(idx, state | null, {quiet = false, heard = null} = {})`, `tag(idx, kind | null)`, `wait(idx | null)`, `learn(on, {instant = false} = {})`, `phase(text)`, `destroy()`
  - `heard` — midi услышанной ноты; `env = {now, raf, caf, canvas, calm}` для тестов
  - `scene.el.dataset`: `view` (`song` | `learn`), `now`, `next` (sf или ''), `hits`, `wrongs`, `misses`, `streak`, `lite` — для проверок в браузере
  - `createFpsGuard({slowMs = 22, spanMs = 2000}) → {feed(dtMs) → boolean}` — true («упростить») после `spanMs` со средним кадром дольше `slowMs`; не сбрасывается
- Правила: за один кадр рисуем один раз (`update` рисует сразу; собственный цикл нужен только для роста грифа, отсвета и подписей и гаснет сам). Шапка (полоса тактов, «N подряд», `phase`) и цифры счёта — элементы страницы; canvas `role="img"`, `aria-label="Гриф и дорожка нот"`. `?fps=1` показывает кадры в секунду.

- [ ] **Step 1: Написать падающие тесты** (fake-dom + `fakeCanvas`, ручные `now`/`raf`)

```js
test('песня: ошибка без подписи и без метки на грифе; разучивание: «Не та: слышу до» и ✕ на 2-1', …);
test('hit после miss: нота верная, misses 0, hits 1', …);
test('quiet: перекраска по итогу не трогает серию и не зовёт onStreak; тепло пересчитано', …);
test('серия: onStreak на 5 и 10; wrong и miss обнуляют', …);
test('load: новый круг чистый, learn остаётся, onHeat(0)', …);
test('wait(i): dataset.now — нота i, next — следующая другая; после конца пусто', …);
test('wait в разучивании рисует пунктир к следующей ноте; в песне и у аккордов его нет', …);
test('tag: «рано» видно у своей ноты и исчезает через 1,2 с', …);
test('countLabels: на счёте видны цифры 1 2 1 2, после счёта пусто', …);
test('в покое кадров нет: после update и 1500 мс raf больше не запрашивается', …);
test('learn: 400 мс до полного роста; calm — сразу', …);
test('resize: раскладка пересчитана, нота с beat = now стоит на nowX', …);
test('fps-guard: 2 с по 30 мс → true; по 16 мс → false; один долгий кадр → false', …);
```

Каждый тест проверяет `scene.el.dataset`, `fakeCanvas().texts` или счётчик `raf`, а не внутренние поля.

- [ ] **Step 2:** `node --test tests/scene.test.mjs` → FAIL, модуля нет.
- [ ] **Step 3:** Реализовать. В «lite» пропускаются отсвет линии, кольцо и свечение меток.
- [ ] **Step 4:** → PASS; `npm test` зелёный.
- [ ] **Step 5:** Commit `Сцена песни: компонент`.

### Task 6: Картинка оживает, Аккордий на сцене

**Files:** Create `app/js/ui/scene/backdrop.js`; Modify `app/css/scene.css`; Test `tests/scene-backdrop.test.mjs`

**Interfaces:**
- Produces: `createBackdrop(screenEl) → {warm(k: 0..1), destroy()}`; `placeAkkordiy(cat: {x, y, h} | null, hostRect)` — ставит на `body` `data-scene="song"` и `--akk-x/--akk-y/--akk-h`, `null` снимает.
- Зима: фон экрана содержит `bg/winter.webp` → слой `winter-thawed.webp` с тем же затемнением, прозрачность = `k`, переход 0,6 с. Если на экране уже есть оставленный «Льдиной» `.lp-bg-fade` — ничего не добавлять. Прочие фоны: 14 огоньков по заданным местам, i-й загорается при `k > i/14`.

- [ ] **Step 1:** Падающие тесты: зима → слой с `winter-thawed.webp`, `warm(0.5)` → `opacity` 0.5; уже оттаяло → слоёв не прибавилось; космодром → 14 огоньков, `warm(0.5)` зажигает 7; `destroy` убирает всё; `placeAkkordiy(null)` снимает `data-scene` и переменные.
- [ ] **Step 2:** `node --test tests/scene-backdrop.test.mjs` → FAIL.
- [ ] **Step 3:** Реализовать; слой вставляется первым в `.screen`, `pointer-events: none`. CSS: `body[data-scene=song] #akk { left: var(--akk-x); top: var(--akk-y); bottom: auto; height: var(--akk-h) }`, реплика остаётся наверху, как сейчас.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Сцена песни: фон оживает, место Аккордия`.

### Task 7: Шаг песни на новой сцене

**Files:** Modify `app/js/steps/song.js`, `app/css/song.css`, `app/css/scene.css`; Test `tests/song-scene-step.test.mjs`

**Interfaces:**
- Consumes: всё из Task 1–6; `hintFrets(song, level)`.
- Produces: `sceneView(practice, perform) → boolean` в `song-logic.js` — большой гриф: `!perform && (practice === 'wait' || practice === 'loop')`.

Что меняется в `song.js`:
- `createLane` + `createFretHint` → один `createSongScene` на шаг; `mountLane` превращается в `scene.load(…)`; `cur.lane` — сцена. При переходе на зелёный уровень сцена создаётся заново, если `hintFrets` стал 0.
- `setPractice` → `scene.learn(sceneView(practice, perform))`; подпись режима → `scene.phase(…)`, `modeTag` удаляется.
- Живая ошибка: `mark(idx, 'wrong', {heard: Math.round(freqToMidi(o.freq))})`, так же в `waitApply` (`waitFeed` передаёт `freq`); в «Жду» ошибка гаснет через 900 мс.
- Пропуски: в `frame` при `judged` → `missedNow(…)` с `fromBeat = strict ? tl.countInBeats : 0` → `mark(i, 'miss')`.
- `hint.update/wait` → `scene.update/wait`; в конце «Жду» `scene.wait(cur.events.length)`.
- Темп: `createSongTempo({tempo, full: song.tempo?.[level] ?? base, …})`; `tempoAdvice` получает `min`; «Выступление» и итог — `tempoText(t, full)`.
- Легенда p i m a — внутри сцены под Аккордием, скрыта при большом грифе; настройка `fingerLegend` действует и на буквы у нот (`showFingers`).
- `onStreak(10, 20, …)` → `ui.pose('celebrate')` на 1,5 с, затем `guitar`, без реплики. `onHeat` → `backdrop.warm`.
- `teardown` и `ui.onCancel`: `scene.destroy()`, `backdrop.destroy()`, `placeAkkordiy(null)`.

- [ ] **Step 1:** Падающие тесты: `sceneView` для четырёх сочетаний; исходник `song.js` не импортирует `visuals/lane.js` и `fret-hint.js`; шаг на fake-dom с поддельными `app`, `ui`: «Жду» → `dataset.view = 'learn'`, верная частота → `hits 1` и следующая цель, неверная → `wrongs 1`, а через 900 мс 0; отмена шага снимает `data-scene`.
- [ ] **Step 2:** `node --test tests/song-scene-step.test.mjs` → FAIL.
- [ ] **Step 3:** Внести изменения; `.sg` без полей по бокам, сцена во всю ширину, у `.sg-ctl` поля по 20 px и нет отступа под аватар.
- [ ] **Step 4:** → PASS; `npm test` зелёный.
- [ ] **Step 5:** Commit `Песня играется на новой сцене`.

### Task 8: Проверка в браузере

**Files:** сценарий `/private/tmp/claude-501/s/750679244517/scratchpad/sbe2e/scene.mjs` (не в репозиторий); правки — в файлах задач 4–7.

- [ ] **Step 1:** Сценарий на 1280×800, 1280×728, 1024×600. Проверяет прямоугольниками: сцена не заходит на кнопки; подпись режима не пересекает шапку; Аккордий не закрывает кнопки итога; строка «Такты:» видна и дорожка ≥ 170; лишней ширины и ошибок консоли нет.
- [ ] **Step 2:** Прогнать и снять: З5 шаг 10 и З3 шаг 2 (без ладов), «Смотри», «Жду» (верная, неверная, конец), «Кусочек» два круга, «Вместе», «Сам» с верными, неверными и пропущенными нотами (поддельный микрофон `app.mic.emitFreq`), «Стоп» посреди, итог, выступление с итогом, песня из песенника «по кусочкам», «Послушать», урок без микрофона, вкладка с `prefers-reduced-motion`. Expected: `ВСЁ OK`.
- [ ] **Step 3:** Плавность: CDP `Emulation.setCPUThrottlingRate` 4, 5 с песни при 1280×800 и DPR 2 → средняя ≥ 45 кадров/с и `data-lite` не включился; при 12-кратном замедлении `data-lite = 1`, ошибок нет.
- [ ] **Step 4:** Просмотреть снимки глазами, найденное исправить (каждая правка логики — с тестом).
- [ ] **Step 5:** Прежние сценарии «Льдины» (`meltbig.mjs`) и упражнений (`tour.mjs`) — без изменений вида. Commit правок, если были.

### Task 9: Уборка

**Files:** Delete `app/js/ui/visuals/fret-hint.js`; Modify `app/js/ui/visuals/fret-hint-logic.js` (остаётся `hintFrets`), `app/js/ui/visuals/lane.js` (убрать `fx`, `aspect`, `tags`, `count`, `countLabels`, `tag`), `app/js/ui/visuals/lane-fx.js` (остаётся `createStreak`), `app/css/song.css`, `app/css/visuals.css`; Test: `tests/fret-hint.test.mjs`, `tests/lane-fx.test.mjs`, `tests/visuals-geometry.test.mjs`

- [ ] **Step 1:** `grep -rn "createFretHint\|createMissTracker\|aspect:\|hintTargets\|hintAt\|hintKey" app/js` → пользователей вне удаляемого нет; `exercise-view.js` и `show.js` удаляемые опции не передают.
- [ ] **Step 2:** Удалить код, его стили и тесты только удалённого поведения; остальные тесты не менять.
- [ ] **Step 3:** `npm test` зелёный; `python3 tools/build_precache.py --out <папка scratchpad>/p.json` содержит все файлы `js/ui/scene/*` и `css/scene.css`; `scene.mjs` и `tour.mjs` ещё раз → `ВСЁ OK`.
- [ ] **Step 4:** Commit `Убрать прежнюю подсказку грифа и лишнее из дорожки`.

## После задач

1. Проверка всей ветки свежим субагентом (opus: нужен независимый взгляд на гонки кадров, микрофона и отмены шага), один проход исправлений.
2. Проверка приватности, выкладка `git push -q origin mvp:main`, ожидание сборки, `scene.mjs` против живого сайта.
3. Отчёт папе: что проверить на планшете (`?fps=1`, слышит ли «Сам» как раньше, замечает ли Фёдор отметки), все принятые решения и отложенные мелочи.
