# Практика как в Yousician — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Каждое игровое упражнение проверяет микрофон и идёт по схеме «Смотри → Репетиция → Выступление» с голосовым отсчётом, метрономом, лесенкой темпа и строгим порогом ≥ 2★. Уроки К4–К6 переделаны под правую руку, есть «Проверка струн», раздел «🎯 Тренировки», тренировка дня, копилка дней и кепки за звёзды.

**Architecture:**
- Выступление строится на шаге `song` (`app/js/steps/song.js`): упражнение — этюд, мини-песня JSON в `app/content/songs/etude-*.json`.
- Чистая логика (лесенка, порог, отсчёт, строгая оценка, задержка, проверка струн, прогресс тренировок) живёт в тестируемых модулях без DOM.
- Тренировки — inline-уроки, их запускает тот же `lesson-player`, как «Мои песни».
- Работа идёт двумя дорожками после общей Task 1:
  - **движок** (Tasks 2–5) — основной worktree, ветка `mvp`;
  - **контент** (Tasks 6–8) — отдельный worktree, ветка `practice-content`, только файлы `app/content/lessons/*.json`, `app/content/songs/etude-*.json`, `app/content/trainings.json`.
  Сливает контроллер.

**Tech Stack:**
- Vanilla ES-модули, Web Audio, `node --test`.
- Без сборки и npm-зависимостей.

**Spec:** `docs/superpowers/specs/2026-12-13-practice-yousician-design.md`. Читать вместе с:
- `.superpowers/sdd/2026-12-12-akkordiy-mvp/lesson-quality-audit.md` (шаги К4–Z10, 15 тренировок, риски);
- `.superpowers/sdd/2026-12-12-akkordiy-mvp/video-candidates.md` (ролики).

## Global Constraints

Действуют все пункты `.superpowers/sdd/2026-12-12-akkordiy-mvp/global-constraints.md` (рантайм без сборки, относительные пути, URL не меняется, ноты и цвета, MIDI открытых струн 1 = 64, 2 = 59, 3 = 55, 4 = 50, 5 = 45, 6 = 40, кнопки ≥ 72 px, реплики ≤ 220 символов, маму звать только «мама», брата — «Ванюша», гигиена коммитов `git commit -m … -- <paths>`, строка `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`) с одной заменой и уточнениями:

1. **Пункт «у каждого шага с прослушиванием есть кнопка «Получилось ✓»» ОТМЕНЁН** решением папы 13.12.
   - Пока `app.mic.state === 'ok'`, у ребёнка этой кнопки нет: шаг завершается только игрой.
   - Пропуск шага — только папой: «👨 Папе» → «⏭ Пропустить шаг» за папиным замком (умножение, `gate` из `app/js/ui/dad.js`).
   - Если микрофон не `ok`: «🎤 Включить микрофон» (`app/js/ui/mic-enable.js`) и тот же папин пропуск.
2. **Порог «Дальше»:** только выступления (этюды и песни уроков, кроме `listenOnly`), ≥ 2★ при темпе ≥ 40. В тренировках и «Моих песнях» порога нет.
3. **Звёзды:** `starsForAccuracy` без изменений (≥ 0,85 → 3, ≥ 0,6 → 2, иначе 1). Строгая оценка (`strict: true`) в выступлениях:
   - не та нота — 0;
   - лишние атаки сверх `ceil(0.25 * n)` — промахи.
4. **Лесенка темпа:** `[max(40, round5(0.6·T)), max(40, round5(0.8·T)), T]` без повторов. Первое выступление — на нижней ступени.
5. **Отсчёт:**
   - 4/4 — 1 такт «Раз, Два, Три, Четыре»;
   - 3/4 — 1 такт «Раз, Два, Три»;
   - 2/4 — 2 такта «Раз, Два, Раз, Два».
   Голосовые id `C-count-1..4`, звучат точно на долях поверх щелчков. Затакт в порог не входит.
6. **Выступление не короче 10 нот:** короткий кусок играется петлёй `loopsForMinNotes(n)` раз (≤ 3) внутри одного выступления.
7. **Задержка микрофона:** `resolveLatencyMs` (Task 1).
   - Пока она не известна (`known: false`), окно засчитывания 400 мс (оценка по высоте), иначе 180 мс.
   - `judgeSong` получает `latencyMs` из неё. Сейчас там жёсткий `0` — это ошибка.
8. **Тексты:**
   - струны по номеру («шестая струна»), никаких «верх/низ»;
   - пальцы по-русски с буквой: «большой (p)», «указательный (i)», «средний (m)», «безымянный (a)»;
   - техника: p идёт сверху вниз и упирается в соседнюю, более тонкую струну; i, m, a щипают вверх к ладони, кисть на месте;
   - без метафор без объяснения.
9. **Новые реплики:**
   - пишутся в `app/content/common.json` (движок) или прямо в шагах урока (контент), с уникальными `id`;
   - новые id движка добавляются в `PENDING` в `tests/common-refs.test.mjs`;
   - озвучивает контроллер (`tools/gen_voice.py`), исполнители mp3 не трогают.
10. **Проверки в браузере:**
    - только `?silent=1` (или `?dev=1&silent=1`), headless Chrome с `--mute-audio`, свой порт ≥ 8800;
    - порт 8765 не трогать.
11. **Прогресс:**
    - новые поля добавляются с дефолтами в `emptyState()` и `parse()`, существующий прогресс Фёдора не теряется;
    - копилка дней `days` никогда не уменьшается.

## Review Focus

1. **Планшет опаздывает на 100–200 мс.** Ребёнок играет в такт, а получает «поздно» и не проходит порог. Тест в Task 1:
   - `judgeSong` с атаками +150 мс и `latencyMs` из `resolveLatencyMs({aecDelayMs:120, aecConverged:true})` даёт 3★;
   - без компенсации, но с `known:false` и окном 400 мс — тоже ≥ 2★.
2. **Шестая слышна на октаву выше.** В выступлении на басах это не «не та нота». Тест: строгий `judgeSong` для `6-0` с атаками 164,8 Гц засчитывает попадания (через `kidPlayed`).
3. **Дёргать струны подряд, чтобы набрать звёзды.** Тест: 4 ноты и 20 случайных атак по нужной струне в окне — < 2★ при `strict`.
4. **Микрофон запрещён или не работает.** Урок не тупик: папин пропуск всегда доступен. Тест в Task 3: пропуск завершает шаг с `score: null`, урок идёт дальше, прогресс сохраняется.
5. **Старый `localStorage` без новых полей** (`trainings`, `stringsCheckedDay`). Тест в Task 1: `parse` старого JSON → поля по умолчанию, старые звёзды на месте.
6. **Ёлочка в 2/4 с затактом.** Счёт — два такта, первая нота не тонет в счёте. Тест в Task 1: `countIn(2)` → `{bars:2, ids:['C-count-1','C-count-2','C-count-1','C-count-2']}`. В Task 2 затакт не входит в оценку.

---

### Task 1: Чистая логика и проверка контента (общая основа обеих дорожек)

**Files:**
- Create: `app/js/core/perform.js`, `app/js/steps/check-strings-logic.js`, `tests/perform.test.mjs`, `tests/check-strings-logic.test.mjs`
- Modify: `app/js/core/judge.js`, `app/js/store/progress.js`, `app/js/core/lesson.js` (`STEP_TYPES`, `validateLesson`, `estimateSeconds`, новый `validateTrainings`), `app/js/core/song.js` (проверка этюдов), `tests/judge.test.mjs`, `tests/progress.test.mjs`, `tests/content.test.mjs`

**Interfaces — Produces:**

`app/js/core/perform.js`:
- `LADDER_MIN = 40`
- `tempoLadder(target: number) → number[]`: по возрастанию, без повторов, шаг округления 5.
  - `tempoLadder(60) → [40, 50, 60]`
  - `tempoLadder(100) → [60, 80, 100]`
  - `tempoLadder(40) → [40]`
- `passesGate(stars: number, tempo: number) → boolean`: `stars >= 2 && tempo >= 40`.
- `countIn(beatsPerBar: number) → { bars: number, ids: string[] }`: по Global Constraint 5. При 6/8 и прочих размерах — 1 такт, id по кругу 1..beatsPerBar (≤ 4).
- `loopsForMinNotes(n: number, min = 10, max = 3) → number`: `n >= min ? 1 : Math.min(max, Math.ceil(min / n))`.
- `failAdvice(failStreak: number) → null | 'slow-or-rehearse'`: при ≥ 3.
- `resolveLatencyMs({ manualMs, aecDelayMs, aecConverged, measuredMs }) → { ms: number, known: boolean }`, приоритет:
  1. `manualMs > 0` → `{ms: manualMs, known: true}`;
  2. `aecConverged && Number.isFinite(aecDelayMs)` → `{ms: aecDelayMs + 30, known: true}`;
  3. `Number.isFinite(measuredMs)` → `{ms: measuredMs, known: true}`;
  4. иначе `{ms: 0, known: false}`.

`app/js/core/judge.js`:
- `judgeSong(events, onsets, { …, strict = false })`. При `strict`:
  - `wrong` весит 0;
  - лишние атаки (не сопоставленные ни с одной нотой) сверх `Math.ceil(0.25 * n)` добавляются к знаменателю: `accuracy = hits / (n + extraOver)`.
  - Возвращает ещё и `extra: number`.
  - Без `strict` поведение прежнее, все старые тесты проходят.
- Сопоставление высоты — через `kidPlayed` (уже есть).

`app/js/steps/check-strings-logic.js`:
- `createStringCheck({ order = [6,5,4,3,2,1], okCents = 20, warnCents = 60, silentMs = 8000, now })`, у объекта методы:
  - `current() → string | null`;
  - `feed({ freq, tMs }) → { string, cents, verdict: 'ok'|'warn'|'off'|null }`. Вердикт выносится по нижней медиане первых 5 замеров атаки. Октава ±1200 сворачивается, как в `tune-logic.js`. Вынес вердикт — переходит к следующей струне.
  - `tick(tMs) → 'silent' | null`: тишина дольше `silentMs` на текущей струне. Один раз на струну.
  - `skip()`: текущая струна получает вердикт `'silent'`.
  - `isDone()`.
  - `summary() → { ok: number[], warn: number[], off: number[], silent: number[] }`.
- `needsDad(summary) → boolean`: есть `warn`, `off` или `silent`.

`app/js/store/progress.js`:
- `emptyState()` и `parse()` получают `trainings: {}`, `stringsCheckedDay: null`. Неверные типы → дефолты.
- `recordTraining(s, id, { stars, accuracy, tempo, dateISO }) → { state, newRecord: boolean }`:
  - `trainings[id] = { stars: max, best: max accuracy, tempo: max tempo среди проходов с stars ≥ 2, plays: +1, last: dateISO }`;
  - `days` += `dateISO` (уникально);
  - `newRecord` = точность выше прежней лучшей или новая максимальная ступень темпа при ≥ 2★.
- `addDay(s, dateISO)`; `daysWithGuitar(s) → number` (`days.length`, копилка).
- `trainingStars(s) → number` — сумма `trainings[*].stars`.
- `TRAINING_CAPS = [[10,'cap-green','Зелёная кепка'],[20,'cap-turquoise','Бирюзовая кепка'],[30,'cap-purple','Фиолетовая кепка'],[45,'cap-rainbow','Радужная кепка']]`.
- `grantTrainingCaps(s) → { state, granted: {id,label}[] }`: дописывает в `rewards` заработанные и ещё не выданные.
- `isTrainingOpen(s, training) → boolean`: `unlockAfter == null` или урок `unlockAfter` есть в `s.done`, или `settings.unlockAll`.
- `trainingOfDay(s, trainings, dateISO) → string[]`: до 3 id открытых тренировок.
  - Порядок: меньше звёзд; при равенстве — `last` раньше (никогда не игранные первыми); при равенстве — детерминированный хеш `dateISO + id`.
  - Весь день один и тот же набор.
- `markStringsChecked(s, dateISO)`; `stringsCheckedToday(s, dateISO) → boolean`.

`app/js/core/lesson.js`:
- `STEP_TYPES` + `'checkStrings'` (полей нет, кроме общих `block`, `dad`, `prompt?`).
- Шаг `song` допускает `perform: true` и `ladder: number[]` (по возрастанию, каждое ≥ 40).
- `estimateSeconds`: `checkStrings` → 40 с; `song` с `perform` → сумма длительностей «Смотри» + репетиции (длина × 1,5) + выступлений по ступеням лесенки + 20 с.
- `validateTrainings(data, ctx)`: `{ trainings: [{ id: /^t\d\d$/, title ≤ 32 символов, icon, unlockAfter: lessonId|null, minutes: 1..3, steps: [шаги урока, кроме finish] }] }`. Шаги проверяются `validateLesson`-правилами. id уникальны.

`app/js/core/song.js`:
- Этюд — песня с `"kind": "etude"`, одним или тремя уровнями.
- Аккомпанемент `{"melody": null, "melodyShift": 0, "bass": false, "pad": null}` (оркестра нет, звучат только щелчки).
- Существующая проверка песен должна это принимать.

**Interfaces — Consumes:** `kidPlayed` (`app/js/core/match.js`), `starsForAccuracy`, существующие `parse`, `emptyState`, `completeLesson`.

- [ ] **Step 1:** Написать падающие тесты.
  - `tests/perform.test.mjs`: лесенка (60, 100, 40, 45); `passesGate`; `countIn(2|3|4)`; `loopsForMinNotes(2)=3`, `(4)=3`, `(5)=2`, `(12)=1`; `failAdvice`; четыре ветки `resolveLatencyMs`.
  - `tests/judge.test.mjs`: Review Focus 1, 2, 3; старые тесты без изменений.
  - `tests/check-strings-logic.test.mjs`:
    - шестая на +10 центов → ok;
    - на +40 → warn;
    - на +150 → off;
    - шестая, услышанная на 164,8 Гц → ok;
    - тишина 8 с → `'silent'` один раз;
    - `summary`/`needsDad`.
  - `tests/progress.test.mjs`: Review Focus 5; `recordTraining` (рекорд и копилка); `grantTrainingCaps` на 9/10/45 звёздах; `trainingOfDay` (детерминированность, ≤ 3, только открытые); `stringsCheckedToday`.
  - `tests/content.test.mjs`: `validateTrainings` на хорошем и плохом примере; шаг `checkStrings` и `song.perform` валидны; этюд-песня валидна.
- [ ] **Step 2:** `node --test tests/perform.test.mjs tests/judge.test.mjs tests/check-strings-logic.test.mjs tests/progress.test.mjs tests/content.test.mjs` — новые тесты падают.
- [ ] **Step 3:** Реализовать интерфейсы выше.
- [ ] **Step 4:** `npm test` — всё проходит.
- [ ] **Step 5:** Коммит `-- <свои файлы>`.

---

## Дорожка «движок» (основной worktree, после Task 1)

### Task 2: Выступление в шаге song

**Files:**
- Modify: `app/js/steps/song.js`, `app/js/steps/song-logic.js`, `app/content/common.json`, `tests/song-logic.test.mjs`, `tests/common-refs.test.mjs`
- Опционально: `app/js/ui/visuals/lane*.js` — крупная цифра счёта.

**Interfaces — Consumes:** всё из `perform.js`, `judgeSong(..., {strict})`, `recordTraining`, `grantTrainingCaps`, `resolveLatencyMs`, `app.mic.aecState()`, `settings.latencyMs`, `settings.measuredLatencyMs` (новое поле, Task 1 добавляет дефолт `null`).

**Interfaces — Produces:**
- Шаг `song` с `perform: true` идёт так:
  1. **Смотри.** Приложение играет партию (pluck по нотам этюда) со щелчками, дорожка бежит, микрофон заглушён (`muteFor`). Аккордий коротко говорит про технику (строка шага `prompt`).
  2. **Репетиция.** Режим «🐾 Жду» на всю пьесу. Кнопка «🎤 Выступление» появляется после одного полного прохода. «🐾 Ещё раз» доступна всегда.
  3. **Выступление.**
     - Счёт `countIn(beatsPerBar)`: голос `C-count-*` на долях + щелчки, крупная цифра на дорожке.
     - Метроном щёлкает весь проход; оркестра нет, у этюда его и не бывает.
     - Короткий кусок — петлёй `loopsForMinNotes`.
     - Оценка `judgeSong(..., { strict: true, latencyMs, windowMs: known ? 180 : 400 })`, затакт исключён.
     - Итог — звёзды и текст «вовремя / рано / поздно / не та струна».
  4. **Лесенка.**
     - Первое выступление — на `ladder[0]`.
     - Если ≥ 2★ и есть следующая ступень: «Быстрее?» (кнопки «🐇 Быстрее» / «🔁 Ещё раз» / «Дальше ▶», если порог пройден).
     - После 3 неудач подряд: `C-perf-slow` и кнопки «🐢 Помедленнее» (ступень вниз) / «🐾 Порепетировать».
- **Порог в уроке:** `ui.setNext()` вызывается только после `passesGate`. Без `perform` песни уроков (не `listenOnly`) тоже открывают «Дальше» только при ≥ 2★. Полный проход «Жду» «Дальше» больше НЕ открывает (`afterWaitPass` больше не возвращает `showNext` в уроке).
- **В тренировке** (`ui.info.training` — id) порога нет: «Дальше ▶» есть всегда. Результат пишется `recordTraining` + `grantTrainingCaps`. При `newRecord` — `C-perf-record`, при новой кепке — `C-cap-new` и праздник.
- **Возврат шага:** `{ score: bestAccuracy, stars: bestStars, tempo: bestPassTempo }`.
- **Новые реплики** в `common.json`: `C-count-1` «Раз», `C-count-2` «Два», `C-count-3` «Три», `C-count-4` «Четыре», `C-perf-watch`, `C-perf-rehearse`, `C-perf-ready`, `C-perf-faster`, `C-perf-slow`, `C-perf-pass`, `C-perf-record`, `C-cap-new`. Все в `PENDING`.

- [ ] **Step 1:** Тесты чистой части потока в `song-logic.js`:
  - `nextLadderStep(ladder, idx, stars) → { idx, offerFaster }`;
  - `slowerStep(ladder, idx)`;
  - `perfNextAllowed({ inTraining, stars, tempo })`;
  - `afterWaitPass` без `showNext` в уроке.
- [ ] **Step 2:** Реализовать поток в `song.js`. Нынешние режимы «Вместе/Сам/Кусочек» для обычных песен остаются.
- [ ] **Step 3:** `npm test`.
- [ ] **Step 4:** Ручная проверка в headless Chrome с поддельным микрофоном (WAV щипков на 60 bpm). Сценарий `scratchpad/micdbg/*.mjs` в контроллере — образец: `?dev=1&silent=1&lesson=…`, где урок временно содержит этюд, или inline-тренировка. Проверить: счёт слышен по событиям (подмена `app.voice.say`), звёзды ≥ 2 на точной игре, «Дальше» скрыт до порога.
- [ ] **Step 5:** Коммит.

### Task 3: Строгий порог в уроке и папин пропуск

**Files:**
- Modify: `app/js/ui/lesson-player.js`, `app/js/ui/dad.js` (экспорт `gate` как `dadGate(container, app, onPass)`), `app/js/steps/play.js`, `app/js/steps/echo.js`, `app/js/steps/melt.js`, `app/js/steps/song.js` (кнопка manual), `tests/lesson-player.test.mjs`, `tests/steps-logic.test.mjs`

**Produces:**
- В панели «👨 Для папы» урока — кнопка «⏭ Пропустить шаг».
  - По ней показывается `dadGate`, после правильного ответа текущий шаг отменяется (`score: null`) и урок идёт к следующему.
  - В inline-уроках (тренировки, песни) кнопки нет: там и так есть «◀ Назад».
- **Кнопка «Получилось ✓» (`createManual`)** показывается ТОЛЬКО при `!micOk(app)`. Пути «бездействие 20 с», «3 ошибки» в melt и idle в echo больше её не показывают при работающем микрофоне. `ui.idleHint()` остаётся.
- **melt:**
  - прощает октаву у басов: сравнение через `kidPlayed`/`stringFromOnset`, как в play;
  - подпись льдинки: валидатор и `melt.js` используют одно и то же имя поля `label`. Совпадающее значение выбрать по фактическим урокам и привести к нему.

- [ ] **Step 1:** Тесты:
  - пропуск шага папой в `tests/lesson-player.test.mjs` (по образцу существующих тестов плеера с фейковым DOM);
  - melt с басом на октаву выше в `tests/steps-logic.test.mjs` или в тесте логики melt.
- [ ] **Step 2:** Реализация. **Step 3:** `npm test`. **Step 4:** Коммит.

### Task 4: Шаг «Проверка струн»

**Files:**
- Create: `app/js/steps/check-strings.js`
- Modify: `app/js/ui/lesson-player.js` (если реестр шагов там), `app/content/common.json`, `tests/common-refs.test.mjs`, CSS в `app/css/*.css` по образцу tuner

**Consumes:** `createStringCheck`, `needsDad`, `markStringsChecked`, `stringsCheckedToday`, `createTuner` (`app/js/ui/tuner.js`, `tunerDing`), `listen`/`micOk` из `mic-util.js`.

**Produces:**
- **Шаг `checkStrings`:**
  - Если `stringsCheckedToday(state, app.today())` → сразу `{ score: null }`, без звука и экрана.
  - Иначе показываются 6 кружков-струн (номер, нота, зверёк). Текущая подсвечена, Аккордий: `C-strings-intro` — «большим пальцем, сверху вниз, по одной».
  - После вердикта кружок становится зелёным (`tunerDing`), жёлтым или красным.
  - `'silent'` → `C-strings-louder` один раз, через ещё 8 с струна помечается silent и проверка идёт дальше.
- **Итог:**
  - Всё ok → `C-strings-ok`, `markStringsChecked`, «Дальше ▶».
  - Есть проблемы → `C-strings-dad` («Папа, подстрой …»), кнопка «🎸 Тюнер (для папы)». Она открывает `createTuner` с `strings` = проблемные и `dadButton: true`. После тюнера или «Папа настроил ✓» → `markStringsChecked` и «Дальше ▶».
  - Порога нет: это не выступление.
- Реплики `C-strings-intro`, `C-strings-louder`, `C-strings-ok`, `C-strings-dad` — в `PENDING`.

- [ ] Тест шага на фейковом микрофоне (по образцу тестов других шагов, если есть; иначе — логика уже покрыта Task 1) → реализация → `npm test` → коммит.

### Task 5: Тренировки, тренировка дня, копилка дней, кепки, версия

**Files:**
- Create: `app/js/ui/trainings.js`, `tests/trainings-ui.test.mjs` (по образцу `tests/*songs*`, если есть)
- Modify: `app/js/ui/home.js`, `app/js/ui/lesson-player.js` (`opts.training` → `ui.info.training`; inline с несколькими шагами), `app/js/ui/dad.js` (версия), `app/js/main.js` (регистрация экрана, загрузка `content/trainings.json`), `app/js/ui/screens.js` при необходимости, `app/content/common.json`, `tests/common-refs.test.mjs`, CSS

**Consumes:** `isTrainingOpen`, `trainingOfDay`, `daysWithGuitar`, `trainingStars`, `TRAINING_CAPS`, `app.content.trainings` (`{trainings:[…]}`; файл пишет Task 6 — до слияния использовать файл-заглушку из 2 тренировок `app/content/trainings.json`, контент-дорожка его заменит).

**Produces:**
- **Экран `trainings`** (`showScreen('trainings')`): сетка карточек.
  - На карточке: иконка, название, ★★☆ (лучшие), рекорд «92 % · ♩ = 60», замок «🔒 после К4».
  - Нажатие → `showScreen('lesson', { lessonId: 'T-'+id, inline: { id: 'T-'+id, steps }, training: id })`.
  - Сверху карточка «⭐ Тренировка дня» (3 id из `trainingOfDay`) → inline-урок из шагов всех трёх подряд. По окончании всех трёх — `chime('success')` и `C-train-dayDone`.
  - Карточка с 3★ получает кнопку «🎙 Записать» → inline-урок `[{type:'record', title, seconds: 35, prompt:{id:'C-train-record', …}}]`.
- **Главный экран:**
  - кнопки «🎯 Тренировки» и «⭐ Тренировка дня» (≥ 72 px, ≤ 3 слов);
  - бейдж «🔥 N дней с гитарой» (`daysWithGuitar`);
  - кепки за тренировки появляются на полке автоматически: полка уже строится из `rewards`, подпись берётся из `TRAINING_CAPS`.
- **Папина панель:** внизу мелко «Версия: <id>». id — суффикс имени кеша `akkordiy-*` из `caches.keys()` или `—`.
- Реплики `C-train-dayDone`, `C-train-record`, `C-train-locked` в `PENDING`.

- [ ] Тесты:
  - чистая часть: формирование карточек из state + trainings, тексты замка и рекорда;
  - `lesson-player` передаёт `ui.info.training`.
- [ ] Реализация → `npm test` → коммит.

---

## Дорожка «контент» (worktree `practice-content` от коммита Task 1)

Общее для Tasks 6–8:
- **Трогать только:** `app/content/lessons/*.json`, `app/content/songs/etude-*.json`, `app/content/trainings.json`, плюс отчёт.
- **Новые реплики** — внутри шагов (`prompt: {id, text}`, `lines`). id уникальны: `K4-…`, `Z1-…`, `T01-…`.
- **Голос не генерировать.** Если тест `common-refs` или манифеста голоса требует mp3 для новых id шагов — добавлять их в его список ожидания по образцу `PENDING` и указать это в отчёте.
- **Методика:**
  - я-мы-ты;
  - сначала p (апояндо, упор в соседнюю струну), потом i m a (щипок к ладони, кисть на месте);
  - теория — вставки ≤ ~40 с голоса между упражнениями, «назвал — сразу сыграл»;
  - ≤ 1 чек-лист на урок (только посадка).
- **Длительность урока** по `estimateSeconds` — 240–720 с (`tests/content.test.mjs`).
- **Ролики:** из `video-candidates.md`. В уроке не больше одного ролика ≤ 2 мин (или с `start/end`, если шаг их поддерживает), лучший по теме. Ролик про настройку из К3 и дальше не использовать.

### Task 6: Этюды и 15 тренировок

**Files:** Create: `app/content/songs/etude-*.json` (сколько нужно), `app/content/trainings.json`.

- **Этюды** — по аудиту §4 и уроку-потребителю:
  - шесть струн туда и обратно;
  - басы с опорой 6-6-5-5-4-4-3-3;
  - i-m-a 3-2-1-2;
  - p-i-m-a [6,3,2,1] и варианты с басом на 5 и 4;
  - p-i-m-i;
  - p-a-m-i;
  - «третья-первая» [3,1,1,3,1] / [3,3,1,1];
  - шагалка i-m на 1-й.
  - Формат: `kind: "etude"`, размер 4/4 (кроме «Ёлочкиных» 2/4), `tempo: {green: T}`, ноты `{sf: "S-0", d}`.
- **`trainings.json`:** 15 тренировок аудита §4 в том же порядке и с теми же `unlockAfter`.
  - №1–6 открываются после K3.
  - Песенные — шаг `song` с `perform: true` и этюдом либо существующей песней (`pozyvnye`, `jingle`, `elochka` + `bars`).
  - Эхо, пульс, ear, melt — существующими шагами.
- [ ] `node --test tests/content.test.mjs` → коммит в ветке `practice-content`.

### Task 7: Уроки К4–К6 под правую руку

**Files:** Modify: `app/content/lessons/K4.json`, `K5.json`, `K6.json`.

- Аудит §3 по К4–К6: убрать, заменить и объединить шаги. `tune` → `{ "type": "checkStrings", "block": "ritual" }`.
- **К4** — большой палец p на басах 6-5-4 с опорой; **К5** — i, m, a на 3-2-1 и чередование; **К6** — переборы p-i-m-a, p-i-m-i, p-a-m-i, бас + перебор. Выступления этюдов с `perform: true`.
- В начале каждого упражнения — одна короткая реплика о технике (Global Constraint 8). В `dad` — на что смотреть папе.
- Запись: в К4 «После» к записи К3 «До» (по аудиту §3.13), в К6 — «Первая посадка».
- [ ] `node --test tests/content.test.mjs` → коммит.

### Task 8: Зимние уроки З1–З10

**Files:** Modify: `app/content/lessons/Z1.json` … `Z10.json`.

- Каждый `tune` → `checkStrings`.
- Шаги-кнопки и пустые действия из аудита (Z2-15, Z6-04, Z6-06, Z9-05, Z1-15 и прочие, что он назвал) — убрать или заменить игрой.
- Выступления песенных шагов не короче 10 нот.
- **Левая рука остаётся обязательной** (решение папы: цель — жёлтый уровень Ёлочки). Перед ней — упражнения постановки правой руки по аудиту.
- Затакт Ёлочки не трогать (счёт решает Task 2).
- [ ] `node --test tests/content.test.mjs` → коммит.

---

### Task 9 (если хватит времени): своя песня про Аккордия «Мяу-мяу, Новый год!»

**Files:** Create: `app/content/songs/meow.json`; Modify: `app/content/trainings.json` (тренировка «Мяу-мяу, Новый год!», открыта после K4).

- **Оригинальная** бодрая мелодия и слова, никаких заимствований из чужих песен: папа просил песню в настроении трека «Мяу-мяу, праздник идёт», но чужую мелодию не берём.
- Зелёный уровень — только открытые струны правой рукой (p на басах + i/m на 1–3), 8 тактов 4/4, ♩ = 80–100, бодрый ритм с «Мяу-мяу!» на сильных долях (это паузы для выкрика ребёнка, а не ноты).
- Жёлтый — добавить 2–3 ноты на ладах 1-й струны.
- Оркестр: `accompaniment` как у `jingle.json`, бас и pad.
- Слова (до 4 строк) — в поле песни для экрана и в шаге тренировки, без имени мамы.
- [ ] `node --test tests/content.test.mjs` → коммит в `practice-content`.

---

## Слияние и выкладка (контроллер)

1. Влить `practice-content` в `mvp` (конфликтов нет: файлы разные; заглушку `trainings.json` заменяет контентная).
2. `npm test` в чистом worktree.
3. Озвучка: `tools/gen_voice.py` для всех новых id (`--dry-run` сначала; > 30 000 символов — спросить папу), очистить `PENDING`.
4. Итоговое ревью всей ветки (opus) → одна волна исправлений → повторное ревью.
5. Headless-прогоны с поддельным микрофоном:
   - выступление этюда (3★, промах, отсчёт);
   - проверка струн (всё ok и одна расстроенная);
   - тренировки и тренировка дня;
   - пропуск папой;
   - урок К4 от начала до первого выступления.
6. Проверка приватности, push `mvp:main`, проверка Pages.
