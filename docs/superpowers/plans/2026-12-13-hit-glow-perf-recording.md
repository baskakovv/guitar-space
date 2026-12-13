# Подсветка попаданий и запись выступлений — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** каждая сыгранная нота заметно вспыхивает, как в Yousician; удачные выступления (2–3★) сами ложатся в «Космический альбом».

**Architecture:**
- Логика серии попаданий — чистый модуль рядом с дорожкой. Сама дорожка `lane.js` получает эффекты в `mark()`.
- Запись выступления — маленький модуль-обёртка над MediaRecorder. Его включает шаг песни на время прогона «Выступление».
- Альбом пропускает новые поля записи (`kind`, `stars`, `level`, `tempo`).

**Tech Stack:** ванильные ES-модули без сборки, SVG, Web Animations, MediaRecorder, IndexedDB, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-songbook-song-planet-design.md`, разделы «1. Подсветка попаданий» и «2. Запись выступлений».

## Global Constraints

- **Цвета.** Попадание — `#3ddc84` (зелёный), неверная нота — красный. Звуков у эффектов нет.
- **Длительность эффектов.** Каждая анимация не дольше 600 мс; плашка серии держится около 1 с.
- **Серия.** Плашка «N подряд! 🔥» на 5, 10, 15…; неверная нота или пропуск обнуляет счёт.
- **Где работает подсветка:** «Вместе», «Сам», «Выступление» (живые метки) и «Репетиция» (ждущий режим).
- **Запись выступления.**
  - Пишется каждое выступление, с начала отсчёта до конца прогона.
  - В альбом попадает только при 2–3★: поля песня (название), уровень, темп, звёзды, дата, урок или тренировка.
  - Неудачные записи не хранятся.
- **Итог при сохранённой записи:** строка «📼 В альбоме ✓ · m:ss», кнопки «▶ Послушать» и «🗑 Эту не надо».
- **Ошибки записи** (нет микрофона, нет MediaRecorder, кончилось место) не ломают выступление и оценку; на итоге тихая строка «запись не сохранилась».
- **В альбоме** у выступления метка вида «⭐⭐ выступление».
- **Тесты:** `npm test` (сейчас 655 зелёных).
- **Проверка в браузере:** только с `?silent=1` или `?dev=1`, Chrome headless с `--mute-audio`, свой сервер на порту ≥ 8800 (8765 не трогать, свой сервер после проверки остановить).
- **Публикация:**
  - `git grep -n -i -f .private-words -- app docs tools tests` даёт 0;
  - коммит `git commit -m … -- <пути>`, в конце строка `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - публикация `git push origin mvp:main`.

## Review Focus

1. После прогона все ноты перекрашиваются по итогу (`song.js`, строка с `verdict.results.forEach(... ln.mark(i, r) ...)`). Это не должно давать 20 вспышек и ложную серию. Нужен тихий режим `mark(..., {quiet: true})` — тест в Task 1 (логика) и проверка в браузере в Task 2.
2. Выступление остановлено на счёте или кнопкой «Стоп» — запись не сохраняется и не висит открытой. Тест в Task 4 (`cancel()`) и в Task 5 (решение `perfTakeAction`).
3. Нет микрофона или MediaRecorder (`getStream(app).stream === null`, нет `MediaRecorder`) — выступление идёт как раньше, без исключений. Тест в Task 4.
4. Альбом отказал по квоте — итог показывает «запись не сохранилась», звёзды и прогресс записаны. Тест в Task 5 (через фальшивый альбом в чистой функции сохранения).
5. Ждущий режим: неверная нота гаснет через 600 мс (`waitApply`). Красная дрожь не должна оставлять ноту красной или сдвинутой. Тест в Task 1 (серия обнуляется на `wrong`) и проверка в браузере в Task 2.

---

### Task 1: Серия попаданий — чистая логика

**Files:**
- Create: `app/js/ui/visuals/lane-fx.js`
- Test: `tests/lane-fx.test.mjs`

**Interfaces:**
- Produces: `createStreak({ every = 5 } = {})` → `{ hit(): number|null, wrong(): void, miss(): void, reset(): void, get count(): number }`. `hit()` возвращает новое значение счёта, если оно кратно `every` (5, 10, …), иначе `null`.
- Produces: `createMissTracker()` → `{ since(evs, states, beatNow, graceBeats = 1): number[] }` — индексы нот, у которых `beat + graceBeats < beatNow`, нет состояния в `states` (Map idx→state) и которые этот трекер ещё не выдавал. Вызывающий засчитывает их серии как `miss`; визуально ноты не красятся.

- [ ] **Step 1: Write the failing test** `tests/lane-fx.test.mjs`:
  - `createStreak`: четыре `hit()` дают `null`, пятый — `5`; ещё пять — `10`; `wrong()` обнуляет; после `wrong()` пятый `hit()` снова `5`; `miss()` тоже обнуляет; `count` отражает текущий счёт.
  - `createMissTracker().since`: ноты на долях `[0, 1, 2, 3]`, `states = new Map([[1, 'hit']])`, `beatNow = 3.5`, `graceBeats = 1` → `[0, 2]`. Повторный вызов с тем же `beatNow` → `[]` (уже выданные не повторяются). При `beatNow = 5` → `[3]`.
- [ ] **Step 2:** `node --test tests/lane-fx.test.mjs` — FAIL (модуля нет).
- [ ] **Step 3:** реализовать `lane-fx.js` (выданные индексы трекер хранит в замыкании).
- [ ] **Step 4:** `node --test tests/lane-fx.test.mjs` — PASS.
- [ ] **Step 5: Commit** `git commit -m "Дорожка: логика серии попаданий" -- app/js/ui/visuals/lane-fx.js tests/lane-fx.test.mjs` (после `git add` этих файлов).

### Task 2: Вспышки на дорожке

**Files:**
- Modify: `app/js/ui/visuals/lane.js` (функция `mark`, слой эффектов, бейджи струн)
- Modify: `app/css/visuals.css` (правила `.lane-note[data-state=…]`, новые классы эффектов)
- Modify: `app/js/steps/song.js` (перекраска по итогу — тихо)

**Interfaces:**
- Consumes: `createStreak`, `createMissTracker` из Task 1.
- Produces: `mark(idx, state, { quiet = false } = {})`. Эффекты и серия — только при `!quiet` и только при переходе в `hit` / `wrong` из другого состояния. Возвращаемый объект дорожки не меняется, кроме этой сигнатуры.

- [ ] **Step 1: Стили.** В `visuals.css` попадание:
  - `.dot` с `fill: #3ddc84`, белая обводка, `filter: drop-shadow(0 0 10px #3ddc84)`;
  - текст тёмно-зелёный `#08331b`;
  - вместо звёздочки галочка: элемент `.check` в `body` ноты, показывается только при `hit`.

  Неверная нота: `.dot` с `fill: #ff5a5a`, анимация `lane-shake` (±6 px по X, 3 колебания, 400 мс).
- [ ] **Step 2: Эффекты в `lane.js`.**
  - Новый слой `g.lane-fx` поверх дорожки, без обрезки.
  - При живом `hit`:
    - (а) зелёное кольцо на линии «сейчас» на высоте струны ноты: `circle` r от R до R+40, `opacity` 0.9 → 0, 500 мс, затем удалить;
    - (б) бейдж струны слева: анимация `transform: scale(1.25)` и `fill` до `#3ddc84` и обратно, 500 мс (сохранить ссылки на круги бейджей по номеру струны);
    - (в) `streak.hit()`; при числе — плашка `text.lane-streak` «N подряд! 🔥» над дорожкой у линии «сейчас», появление и исчезновение за 1000 мс, затем удалить.
  - При живом `wrong` — `streak.wrong()`.
  - В `update(beatNow)` — `missTracker.since(...)` и `streak.miss()` для каждого просроченного индекса, кроме режима `fit`.
  - Состояния нот для трекера хранить в `Map` внутри `mark`.
- [ ] **Step 3: Тихая перекраска.** `song.js`: в `runPass` → `end`: `ln.mark(i, r, { quiet: true })`.
- [ ] **Step 4: Тесты.** `npm test` — все зелёные; модуль дорожки импортируется без DOM-ошибок.
- [ ] **Step 5: Проверка в браузере.**
  - Свой сервер: `python3 -m http.server 8856 -d app` в фоне.
  - Headless Chrome с `--mute-audio` через playwright-core. Как подключать — см. образец `/private/tmp/claude-501/s/750679244517/scratchpad/e2e/rhythm.mjs`.
  - Открыть `http://localhost:8856/?silent=1`. В странице импортировать `./js/ui/visuals/lane.js`, создать дорожку на 8 нот в контейнере 1200×500, вызвать `update(2.0)`, `mark(0,'hit')` … `mark(4,'hit')`, `mark(5,'wrong')`.
  - Снять кадры через 150 мс и через 1200 мс:
    - на первом видны зелёные ноты, кольцо у линии «сейчас» и плашка «5 подряд! 🔥»;
    - на втором плашки и колец нет, нота 5 красная без сдвига;
    - ошибок `pageerror` нет.
  - Затем `mark(0,'hit',{quiet:true})` на свежей дорожке: кольца и плашки нет.
  - Остановить сервер.
- [ ] **Step 6: Commit** `-- app/js/ui/visuals/lane.js app/css/visuals.css app/js/steps/song.js`, сообщение «Дорожка: зелёные вспышки попаданий, серия, дрожь неверной ноты».

### Task 3: Альбом хранит выступления

**Files:**
- Modify: `app/js/store/album.js` (`add`, `list`)
- Modify: `app/js/ui/album.js` (`row`: подпись)
- Modify: `app/js/core/album-format.js` (новая функция подписи)
- Test: `tests/album.test.mjs`

**Interfaces:**
- Produces: `album.add({ blob, title, lessonId, dateISO, seconds, kind?, stars?, level?, tempo? })` сохраняет новые поля как есть (`kind` — `'perf'` или отсутствует). `list()` возвращает их же.
- Produces: `perfLabel({ kind, stars })` в `album-format.js` → `'⭐⭐ выступление'` (звёзд по числу `stars`) для `kind === 'perf'`, иначе `''`.

- [ ] **Step 1: Failing test** в `tests/album.test.mjs` по образцу соседних тестов с фальшивой IndexedDB:
  - `add` с `kind: 'perf', stars: 2, level: 'green', tempo: 60` → `list()[0]` содержит эти поля;
  - старая запись без них → полей нет (`undefined`);
  - `perfLabel({kind:'perf', stars:3})` → `'⭐⭐⭐ выступление'`;
  - `perfLabel({})` → `''`.
- [ ] **Step 2:** `node --test tests/album.test.mjs` — FAIL.
- [ ] **Step 3:** реализовать. В `ui/album.js` в `row()` подпись `sub` получает `perfLabel(t)` первым элементом (пустые отфильтровываются, как сейчас).
- [ ] **Step 4:** тест — PASS; `npm test` — зелёный.
- [ ] **Step 5: Commit** «Альбом: поля выступления и подпись ⭐ выступление».

### Task 4: Модуль записи выступления

**Files:**
- Create: `app/js/steps/perf-recorder.js`
- Test: `tests/perf-recorder.test.mjs`

**Interfaces:**
- Consumes: `pickMime` из `app/js/steps/record-logic.js`.
- Produces: `createPerfRecorder({ stream, MediaRecorderCtor = globalThis.MediaRecorder, now = () => performance.now() })` → `{ ok: boolean, start(): void, stop(): Promise<{ blob, seconds } | null>, cancel(): void }`.
  - `ok === false`, когда нет потока или конструктора; тогда все методы ничего не делают, а `stop()` → `null`.
  - `stop()` дожидается `onstop` и собирает чанки; если записано меньше 1 с — `null`.
  - `cancel()` останавливает без сборки, последующий `stop()` → `null`.
  - Любое исключение рекордера → `null` и `console.warn`, наружу не летит.

- [ ] **Step 1: Failing test** с фальшивым `MediaRecorder` (класс с `start`, `stop` → вызывает `ondataavailable({data: new Blob(['x'])})` и `onstop()`, статический `isTypeSupported`) и управляемым `now`:
  - без потока → `ok === false`, `await stop() === null`;
  - старт в t=0, стоп в t=5000 → `{ blob, seconds: 5 }`, `blob.size > 0`;
  - стоп в t=500 → `null`;
  - `cancel()` после `start()` → `stop()` даёт `null`, у фальшивки вызван `stop`;
  - конструктор бросает → `ok === true`, но `start()` не бросает и `stop()` → `null`.
- [ ] **Step 2:** FAIL. **Step 3:** реализовать. **Step 4:** PASS.
- [ ] **Step 5: Commit** «Запись выступления: модуль рекордера».

### Task 5: Шаг песни записывает выступления

**Files:**
- Modify: `app/js/steps/song-logic.js` (чистое решение)
- Modify: `app/js/steps/song.js` (ветка выступления и `showPerfResult`)
- Modify: `app/content/common.json` — секция `perf`, поле `takeFail` с текстом `"запись не сохранилась"`. Только экранная строка: без `id` её не озвучивают; проверить, что тест озвучки не требует mp3 для строк без `id`.
- Test: `tests/song-logic.test.mjs`

**Interfaces:**
- Consumes: `createPerfRecorder` (Task 4), `getStream` из `app/js/steps/record.js`, `album.add` с полями Task 3, `createPlayback` из `app/js/ui/playback.js` (как в `record.js`).
- Produces (`song-logic.js`):
  - `perfTakeAction({ aborted, stars, take })` → `'drop' | 'save'`: `'save'` только при `!aborted && stars >= 2 && take`.
  - `async saveTake(album, { take, title, lessonId, dateISO, stars, level, tempo })` → `{ id, seconds } | { error: 'quota' | 'fail' }`. Ловит ошибку `album.add`, квоту отличает по `isQuotaError`.

- [ ] **Step 1: Failing tests:**
  - `perfTakeAction`: `aborted` → `'drop'`; 1★ → `'drop'`; 2★ без `take` → `'drop'`; 3★ с `take` → `'save'`.
  - `saveTake` с фальшивым альбомом: успех → `{id: 7, seconds: 12}`, в `add` пришли `kind: 'perf'`, `stars`, `level`, `tempo`, `title`; `add` бросает `{name: 'QuotaExceededError'}` → `{error: 'quota'}`; любая другая ошибка → `{error: 'fail'}`.
- [ ] **Step 2:** FAIL. **Step 3:** реализовать функции в `song-logic.js`.
- [ ] **Step 4: Встроить в `song.js`.**
  - Перед `perfPass('perform', …)`: `const rec = createPerfRecorder({ stream: getStream(app).stream }); rec.start();`.
  - После прогона: если `out.aborted` → `rec.cancel()`, иначе `const take = await rec.stop()`.
  - После оценки: при `perfTakeAction(...) === 'save'` → `saveTake(app.album ?? album, { take, title: song.title, lessonId: ui.lesson?.id ?? '', dateISO: app.today(), stars: v.stars, level, tempo: out.tempo })`.
  - `showPerfResult` получает `take: { id, seconds } | { error } | null`:
    - при `id` — строка `📼 В альбоме ✓ · ${durationText(seconds)}` и две кнопки:
      - «▶ Послушать» — `createPlayback` по `album.get(id)`, стоп при уходе;
      - «🗑 Эту не надо» — `album.remove(id)`, строка меняется на «Запись убрана», кнопки исчезают;
    - при `error` — тихая строка `common.perf.takeFail`.
  - Записи «Смотри» и репетиций нет.
- [ ] **Step 5:** `npm test` — зелёный.
- [ ] **Step 6: Проверка в браузере** (сервер на 8857, `?dev=1&silent=1&devStream=1` — `getStream` даёт искусственный поток только в dev):
  - открыть тренировку с песней (экран «Тренировки», первая песенная), запустить «Выступление»;
  - через `page.evaluate` вызвать итог с 2★ невозможно без игры, поэтому проверить:
    - (а) запуск и остановка «Стоп» не создают записей в альбоме (`album.list()` пуст);
    - (б) прогон без нот даёт 1★ и записей нет;
    - (в) ошибок `pageerror` нет.

  Сохранение при 2★ покрыто тестами Step 1. Остановить сервер.
- [ ] **Step 7: Commit** «Выступления на 2–3★ сами ложатся в альбом» -- перечисленные файлы.

### Task 6: Публикация

- [ ] **Step 1:** `npm test` — все зелёные.
- [ ] **Step 2:** `git grep -n -i -f .private-words -- app docs tools tests` — 0 строк (сами слова не печатать).
- [ ] **Step 3:** `git push -q origin mvp:main`; дождаться `gh run list -R baskakovv/guitar-space -L 1` → `completed success`.
- [ ] **Step 4:** живой сайт отдаёт новый `js/ui/visuals/lane-fx.js` (код 200) и `js/steps/perf-recorder.js` (код 200).
